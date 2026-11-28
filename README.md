# Stepwise

Upload a long lab manual, follow short steps that ask for each answer once, and download the original file with every answer in the right place.

The product and engineering constitution lives in [`spec/`](spec): [Mission](spec/Mission.md), [Tech](spec/Tech.md), [Roadmap](spec/Roadmap.md), and decision records in [`spec/adr/`](spec/adr).

## Repository

```
apps/web            Next.js app (Cloudflare Workers in production)
services/engine     Python Document Engine: ingest, understanding, write-back (Azure Container Apps)
packages/schema     TypeScript types generated from the engine's Lab Schema, plus shared formula test vectors
fixtures/manuals    Golden corpus of lab manuals used by tests and evals
infra/terraform     Azure and Cloudflare infrastructure
spec/               Mission, Tech, Roadmap, ADRs
```

## Local development

Prerequisites: Node 24, pnpm, Python 3.13 with [uv](https://docs.astral.sh/uv/), PostgreSQL 17, and LibreOffice (for DOCX to PDF).
On macOS: `brew install postgresql@17 uv && brew install --cask libreoffice && brew services start postgresql@17`.

```sh
createdb stepwise && createdb stepwise_test
pnpm install
(cd services/engine && uv sync && uv run python scripts/build_fixtures.py)
pnpm setup:dev      # writes apps/web/.env.local and services/engine/.env, migrates the database
pnpm dev            # Azurite (Blob + Queue), engine API, engine worker, web app
```

Open http://localhost:3100.
Verification emails are not sent locally; they appear at http://localhost:3100/api/dev/mailbox.

Without an Anthropic key, the engine uses a deterministic stand-in for the model (`STEPWISE_DEV_FAKE_MODEL=true`) so the whole app works offline.
To use Claude, set `ANTHROPIC_API_KEY` and `STEPWISE_DEV_FAKE_MODEL=false` in `services/engine/.env`.

## Checks

```sh
# Engine
cd services/engine
uv run ruff format --check src scripts tests && uv run ruff check src scripts tests
uv run pyright
uv run pytest

# Web
pnpm --filter @stepwise/schema check     # generated types match the engine's schema
pnpm --filter @stepwise/web lint
pnpm --filter @stepwise/web typecheck
pnpm --filter @stepwise/web test          # unit tests (needs the stepwise_test database)
pnpm --filter @stepwise/web test:e2e      # end to end, against a running `pnpm dev`
pnpm format:check
```

After changing `services/engine/src/stepwise_engine/schema.py`:

```sh
(cd services/engine && PYTHONPATH=src uv run python -m stepwise_engine.cli export-schema ../../packages/schema/contract.schema.json)
pnpm schema
```

After changing prompts or the model, run the eval against Claude (costs real money):

```sh
cd services/engine && ANTHROPIC_API_KEY=... uv run python scripts/eval.py --out eval.json
```

## Deployment

See [`infra/README.md`](infra/README.md).
