"""Request signing, student key encryption, and the API's authentication."""

from __future__ import annotations

import base64
import json
import os
from pathlib import Path

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi.testclient import TestClient

from stepwise_engine import api
from stepwise_engine.keys import KeyDecryptionError, LocalUnwrapper, decrypt_key
from stepwise_engine.schema import EncryptedKey
from stepwise_engine.settings import get_settings
from stepwise_engine.signing import HEADER, SignatureError, sign, verify
from stepwise_engine.storage import LocalBlobStore

SECRET = "k" * 40


def test_signature_roundtrip_and_tamper() -> None:
    body = b'{"a":1}'
    header = sign(SECRET, body, timestamp=1_000)
    verify(SECRET, body, header, now=1_100)
    with pytest.raises(SignatureError, match="bad signature"):
        verify(SECRET, b'{"a":2}', header, now=1_100)
    with pytest.raises(SignatureError, match="expired"):
        verify(SECRET, body, header, now=1_000 + 301)
    with pytest.raises(SignatureError, match="missing"):
        verify(SECRET, body, None)


def _keypair() -> tuple[str, rsa.RSAPublicKey]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    ).decode()
    return pem, key.public_key()


def _encrypt_like_web(public: rsa.RSAPublicKey, secret: str, kid: str) -> EncryptedKey:
    """Mirror of apps/web/src/server/keys.ts: AES-256-GCM data key wrapped with RSA-OAEP-256."""
    data_key = AESGCM.generate_key(bit_length=256)
    iv = os.urandom(12)
    ciphertext = AESGCM(data_key).encrypt(iv, secret.encode(), None)
    wrapped = public.encrypt(
        data_key,
        padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None),
    )

    def b64(raw: bytes) -> str:
        return base64.b64encode(raw).decode()

    return EncryptedKey(kid=kid, wrapped_key=b64(wrapped), iv=b64(iv), ciphertext=b64(ciphertext))


def test_student_key_decrypts_only_with_matching_kek() -> None:
    pem, public = _keypair()
    encrypted = _encrypt_like_web(public, "sk-ant-test-123", "kek-1")
    assert decrypt_key(encrypted, LocalUnwrapper("kek-1", pem)) == "sk-ant-test-123"

    with pytest.raises(KeyDecryptionError, match="key-encryption key"):
        decrypt_key(encrypted, LocalUnwrapper("kek-2", pem))

    other_pem, _ = _keypair()
    with pytest.raises(KeyDecryptionError, match="could not be decrypted"):
        decrypt_key(encrypted, LocalUnwrapper("kek-1", other_pem))

    tampered = encrypted.model_copy(update={"ciphertext": base64.b64encode(b"x" * 31).decode()})
    with pytest.raises(KeyDecryptionError):
        decrypt_key(tampered, LocalUnwrapper("kek-1", pem))


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("STEPWISE_SHARED_SECRET", SECRET)
    monkeypatch.setenv("STEPWISE_DEV_FAKE_MODEL", "true")
    get_settings.cache_clear()
    api._store.cache_clear()  # pyright: ignore[reportPrivateUsage]
    monkeypatch.setattr(api, "_store", lambda: LocalBlobStore(tmp_path))
    return TestClient(api.app)


def _post(client: TestClient, path: str, payload: object, secret: str = SECRET):
    body = json.dumps(payload).encode()
    return client.post(
        path,
        content=body,
        headers={"Content-Type": "application/json", HEADER: sign(secret, body)},
    )


def test_api_rejects_unsigned_and_wrongly_signed(client: TestClient) -> None:
    assert client.get("/healthz").status_code == 200
    assert client.head("/healthz").status_code == 200
    # Only the development model says so; the e2e tests refuse to upload against a real one.
    expected = "dev" if get_settings().dev_fake_model else None
    assert client.get("/healthz").json().get("model") == expected
    assert client.post("/v1/estimate", json={}).status_code == 401
    assert _post(client, "/v1/estimate", {}, secret="wrong" * 10).status_code == 401


def test_api_estimate_for_a_stored_manual(
    client: TestClient, manuals: Path, tmp_path: Path
) -> None:
    store = LocalBlobStore(tmp_path)
    store.write("documents/m.pdf", (manuals / "physics-pendulum.pdf").read_bytes(), "x")
    response = _post(
        client,
        "/v1/estimate",
        {"provider": "anthropic", "document_blob": "documents/m.pdf", "format": "pdf"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["model"] == "claude-opus-5-5"
    assert 0 < body["low_usd"] < body["high_usd"] < 5
    assert body["page_count"] == 1
