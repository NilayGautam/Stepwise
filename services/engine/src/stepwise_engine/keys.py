"""Decrypting student API keys.

The web app encrypts each key with the engine's public key (RSA-OAEP-256 wrapping an AES-256-GCM
data key) and stores only ciphertext; it can never read a key back. Only the engine can unwrap the
data key: with a local private key in development, or through Azure Key Vault in production,
where the private key never leaves the vault.
"""

from __future__ import annotations

import base64
from typing import Protocol

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from stepwise_engine.schema import EncryptedKey
from stepwise_engine.settings import Settings


class KeyDecryptionError(Exception):
    pass


class KeyUnwrapper(Protocol):
    kid: str

    def unwrap(self, wrapped: bytes) -> bytes: ...


class LocalUnwrapper:
    def __init__(self, kid: str, pem: str) -> None:
        key = serialization.load_pem_private_key(pem.encode(), password=None)
        if not isinstance(key, rsa.RSAPrivateKey):
            msg = "The key-encryption key must be an RSA private key."
            raise TypeError(msg)
        self.kid = kid
        self._key = key

    def unwrap(self, wrapped: bytes) -> bytes:
        return self._key.decrypt(
            wrapped,
            padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None),
        )


class KeyVaultUnwrapper:
    def __init__(self, kid: str, key_id: str) -> None:
        from azure.identity import DefaultAzureCredential  # noqa: PLC0415
        from azure.keyvault.keys.crypto import (  # noqa: PLC0415
            CryptographyClient,
            KeyWrapAlgorithm,
        )

        self.kid = kid
        self._client = CryptographyClient(key_id, DefaultAzureCredential())
        self._alg = KeyWrapAlgorithm.rsa_oaep_256

    def unwrap(self, wrapped: bytes) -> bytes:
        return self._client.unwrap_key(self._alg, wrapped).key


def unwrapper_from_settings(settings: Settings) -> KeyUnwrapper:
    if settings.key_vault_key_id:
        return KeyVaultUnwrapper(settings.kek_id, settings.key_vault_key_id)
    if settings.kek_private_key_pem:
        return LocalUnwrapper(settings.kek_id, settings.kek_private_key_pem.replace("\\n", "\n"))
    msg = "Configure STEPWISE_KEY_VAULT_KEY_ID or STEPWISE_KEK_PRIVATE_KEY_PEM."
    raise RuntimeError(msg)


def decrypt_key(encrypted: EncryptedKey, unwrapper: KeyUnwrapper) -> str:
    if encrypted.kid != unwrapper.kid:
        msg = "This key was encrypted with a key-encryption key the engine does not have."
        raise KeyDecryptionError(msg)
    try:
        data_key = unwrapper.unwrap(base64.b64decode(encrypted.wrapped_key))
        plaintext = AESGCM(data_key).decrypt(
            base64.b64decode(encrypted.iv), base64.b64decode(encrypted.ciphertext), None
        )
    except (ValueError, InvalidTag) as exc:
        msg = "The stored API key could not be decrypted."
        raise KeyDecryptionError(msg) from exc
    return plaintext.decode()
