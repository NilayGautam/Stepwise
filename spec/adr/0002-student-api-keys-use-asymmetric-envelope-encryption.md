# ADR 0002: Student API keys use asymmetric envelope encryption

Status: accepted (2026-11-27)

## Context

Students past their free allowance bring their own API key (Mission, Business model).
The spec requires that the web app can store and forward a key but never read it back.

## Decision

The web app holds only an RSA public key.
It encrypts each API key with a random AES-256-GCM data key and wraps that data key with RSA-OAEP-256 (WebCrypto, so it runs on Workers).
Only the engine can unwrap: in production through Azure Key Vault, where the private key never leaves the vault; locally with a development key pair.
Keys are validated with the provider through the engine before they are saved, never logged, and never returned to the browser; the UI shows only a short hint.

## Consequences

- A database or Worker compromise alone does not reveal student keys.
- Rotating the key-encryption key means re-encrypting stored keys (or asking students to re-enter them); `kid` on every ciphertext makes that detectable.
