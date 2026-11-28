"""Shared test fixtures."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

os.environ.setdefault("STEPWISE_SHARED_SECRET", "test-secret-" + "x" * 32)

REPO = Path(__file__).resolve().parents[3]
MANUALS = REPO / "fixtures" / "manuals"
SCHEMA_DIR = REPO / "packages" / "schema"


@pytest.fixture(scope="session")
def manuals() -> Path:
    if not (MANUALS / "manifest.json").exists():
        pytest.fail("Run `uv run python scripts/build_fixtures.py` to build the corpus.")
    return MANUALS


def soffice_available() -> bool:
    from stepwise_engine.settings import get_settings  # noqa: PLC0415

    path = get_settings().soffice_path
    return (
        any((Path(d) / path).exists() for d in os.environ.get("PATH", "").split(os.pathsep))
        or Path(path).exists()
    )
