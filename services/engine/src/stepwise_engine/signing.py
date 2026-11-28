"""HMAC request signing between the web app and the engine (both directions).

Header ``X-Stepwise-Signature: t=<unix seconds>,v1=<hex hmac-sha256 of "<t>.<body>">``.
The same scheme is implemented in apps/web/src/server/engine/signing.ts.
"""

from __future__ import annotations

import hashlib
import hmac
import time

HEADER = "X-Stepwise-Signature"
TOLERANCE_SECONDS = 300


class SignatureError(Exception):
    pass


def sign(secret: str, body: bytes, timestamp: int | None = None) -> str:
    ts = int(time.time()) if timestamp is None else timestamp
    mac = hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return f"t={ts},v1={mac}"


def verify(secret: str, body: bytes, header: str | None, now: int | None = None) -> None:
    if not header:
        msg = "missing signature"
        raise SignatureError(msg)
    parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)
    try:
        ts = int(parts["t"])
        given = parts["v1"]
    except (KeyError, ValueError) as exc:
        msg = "malformed signature"
        raise SignatureError(msg) from exc
    current = int(time.time()) if now is None else now
    if abs(current - ts) > TOLERANCE_SECONDS:
        msg = "signature expired"
        raise SignatureError(msg)
    expected = hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, given):
        msg = "bad signature"
        raise SignatureError(msg)
