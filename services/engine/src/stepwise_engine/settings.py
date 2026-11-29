"""Engine configuration, read from STEPWISE_* environment variables (and services/engine/.env)."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ENGINE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="STEPWISE_", env_file=ENGINE_DIR / ".env", extra="ignore"
    )

    # Storage: a connection string (local Azurite) or an account URL with managed identity.
    storage_connection_string: str | None = None
    blob_account_url: str | None = None
    queue_account_url: str | None = None
    blob_container: str = "stepwise"
    queue_name: str = "ingest-jobs"

    # Web app callbacks and request signing (HMAC-SHA256, shared with the web app).
    webhook_url: str = "http://localhost:3100/api/engine/events"
    shared_secret: str = Field(min_length=32)

    # Key-encryption key for student API keys: a local PEM in development, Key Vault in prod.
    kek_id: str = "local-1"
    kek_private_key_pem: str | None = None
    key_vault_key_id: str | None = None

    # Limits (spec/Tech.md: Quotas and abuse protection).
    max_bytes: int = 25 * 1024 * 1024
    max_pages: int = 100
    max_repairs: int = 2

    soffice_path: str = "soffice"

    # Stepwise's own Anthropic key, for the free hosted allowance. Read from ANTHROPIC_API_KEY
    # (environment or .env) so the key is never logged or printed with the settings.
    anthropic_api_key: SecretStr | None = Field(
        default=None,
        validation_alias=AliasChoices("ANTHROPIC_API_KEY", "STEPWISE_ANTHROPIC_API_KEY"),
    )

    # Model for each processing pass (spec/Tech.md, LLM usage). Any key of ANTHROPIC_MODELS;
    # changed only after `scripts/eval.py` shows quality holds on the corpus.
    outline_model: str = "claude-opus-5-5"
    section_model: str = "claude-opus-5-5"
    figures_model: str = "claude-haiku-5-5"

    # Development only: a deterministic stand-in for the model, so the app runs without an API key.
    # Never enable in production.
    dev_fake_model: bool = False


@lru_cache
def get_settings() -> Settings:
    return Settings()  # pyright: ignore[reportCallIssue]
