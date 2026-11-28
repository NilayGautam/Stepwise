# Stepwise Document Engine. One image, two roles:
#   API (Azure Container App):       stepwise-engine serve --host 0.0.0.0 --port 8080
#   Worker (Azure Container Apps Job): stepwise-engine worker --once
FROM python:3.13-slim-bookworm AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    STEPWISE_SOFFICE_PATH=/usr/bin/soffice

# LibreOffice (DOCX to PDF), Tesseract (OCR for scanned manuals), and metric-compatible fonts, so
# converted PDFs keep Word's layout:
# Carlito = Calibri, Caladea = Cambria, Liberation = Arial / Times New Roman / Courier New.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui fonts-crosextra-carlito fonts-crosextra-caladea \
      tesseract-ocr tesseract-ocr-eng \
      fonts-liberation fonts-dejavu-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:0.13 /uv /usr/local/bin/uv

WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src ./src
RUN uv sync --frozen --no-dev --no-editable

RUN useradd --create-home --uid 10001 engine
USER engine
ENV PATH="/app/.venv/bin:$PATH" HOME=/home/engine

EXPOSE 8080
CMD ["stepwise-engine", "serve", "--host", "0.0.0.0", "--port", "8080"]
