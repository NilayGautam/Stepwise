"""DOCX to PDF conversion with headless LibreOffice."""

from __future__ import annotations

import subprocess
import tempfile
from pathlib import Path

from stepwise_engine.settings import Settings

TIMEOUT_SECONDS = 120


class ConversionError(Exception):
    pass


def docx_to_pdf(data: bytes, settings: Settings) -> bytes:
    with tempfile.TemporaryDirectory(prefix="stepwise-convert-") as tmp:
        work = Path(tmp)
        source = work / "manual.docx"
        source.write_bytes(data)
        profile = (work / "profile").as_uri()
        # A private profile per conversion lets conversions run concurrently and keeps them
        # isolated from any other LibreOffice state.
        cmd = [
            settings.soffice_path,
            f"-env:UserInstallation={profile}",
            "--headless",
            "--norestore",
            "--convert-to",
            "pdf",
            "--outdir",
            str(work),
            str(source),
        ]
        try:
            subprocess.run(  # noqa: S603
                cmd, check=True, capture_output=True, timeout=TIMEOUT_SECONDS
            )
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as exc:
            msg = "The document could not be converted to PDF."
            raise ConversionError(msg) from exc
        out = work / "manual.pdf"
        if not out.exists():
            msg = "The document could not be converted to PDF."
            raise ConversionError(msg)
        return out.read_bytes()
