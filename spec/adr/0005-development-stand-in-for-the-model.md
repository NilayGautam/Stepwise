# ADR 0005: A deterministic development stand-in for the model

Status: accepted (2026-11-27)

## Context

The full app (upload, processing, runner, finish) must run locally and in CI without an API key or model cost, and tests must be deterministic.

## Decision

With `STEPWISE_DEV_FAKE_MODEL=true`, the engine replaces the model with a deterministic stand-in that builds outlines and sections directly from detected candidates.
It is selected only by that setting, which production never sets.
Model quality is measured separately by `services/engine/scripts/eval.py` against the real model.

## Consequences

- End-to-end tests exercise the real pipeline, validation, publishing, and write-back on every change.
- Step wording in development is mechanical; it is not representative of what students see.
