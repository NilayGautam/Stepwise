"""Anthropic adapter for ModelGateway, built on the official ``anthropic`` SDK."""

from __future__ import annotations

import base64
from typing import Any

import anthropic
from pydantic import BaseModel

from stepwise_engine.llm.gateway import (
    ALLOWLIST,
    ANTHROPIC_MODELS,
    DocumentPayload,
    ModelChoice,
    ModelRequest,
    ModelResult,
    ProviderError,
    ProviderKeyError,
    ProviderOutputError,
    ProviderRateLimitError,
    ProviderRefusalError,
    Purpose,
    cost_usd,
)
from stepwise_engine.schema import Provider, Usage

FALLBACK_BETA = "server-side-fallback-2026-07-01"


class AnthropicGateway:
    def __init__(
        self,
        api_key: str | None = None,
        *,
        choice: ModelChoice | None = None,
        models: dict[Purpose, ModelChoice] | None = None,
    ) -> None:
        # api_key=None resolves credentials from the environment (hosted mode).
        self._client = anthropic.Anthropic(api_key=api_key, max_retries=3, timeout=900.0)
        self._choice = choice or ALLOWLIST[Provider.ANTHROPIC]
        self._models = models or {}

    @property
    def choice(self) -> ModelChoice:
        return self._choice

    def model_for(self, purpose: Purpose) -> ModelChoice:
        return self._models.get(purpose, self._choice)

    def validate_key(self) -> None:
        try:
            self._client.models.retrieve(self._choice.model)
        except anthropic.APIError as exc:
            raise _classify(exc) from exc

    def _content(self, request: ModelRequest[Any]) -> list[dict[str, Any]]:
        return message_content(request.document, request.task)

    def generate[T: BaseModel](self, request: ModelRequest[T]) -> ModelResult[T]:
        choice = self.model_for(request.purpose)
        fallback: dict[str, Any] = (
            {"betas": [FALLBACK_BETA], "fallbacks": "default"} if choice.server_fallback else {}
        )
        try:
            with self._client.beta.messages.stream(
                model=choice.model,
                max_tokens=request.max_tokens,
                system=[{"type": "text", "text": request.system}],
                messages=[{"role": "user", "content": self._content(request)}],  # type: ignore[list-item]
                output_format=request.output_type,
                output_config={"effort": request.effort},
                **fallback,
            ) as stream:
                message = stream.get_final_message()
        except anthropic.APIError as exc:
            raise _classify(exc) from exc

        request_id = getattr(message, "_request_id", None)
        usage = Usage(
            provider=Provider.ANTHROPIC,
            model=message.model,
            input_tokens=message.usage.input_tokens or 0,
            output_tokens=message.usage.output_tokens or 0,
            cache_read_tokens=message.usage.cache_read_input_tokens or 0,
            cache_write_tokens=message.usage.cache_creation_input_tokens or 0,
        )
        # A server-side fallback may answer on another model; bill the model that answered.
        usage.cost_usd = cost_usd(ANTHROPIC_MODELS.get(message.model, choice), usage)

        if message.stop_reason == "refusal":
            raise ProviderRefusalError(
                "The model declined to process this manual.", request_id=request_id
            )
        if message.stop_reason == "max_tokens":
            raise ProviderOutputError("The model's answer was cut off.", request_id=request_id)
        parsed = message.parsed_output
        if parsed is None:
            raise ProviderOutputError(
                "The model's answer could not be read.", request_id=request_id
            )
        return ModelResult(output=parsed, usage=usage)


def _classify(exc: anthropic.APIError) -> ProviderError:
    request_id = getattr(exc, "request_id", None)
    message = str(getattr(exc, "message", "") or exc)
    if isinstance(exc, anthropic.AuthenticationError):
        return ProviderKeyError(
            "The API key was rejected. Check that it is correct.", request_id=request_id
        )
    if isinstance(exc, anthropic.PermissionDeniedError):
        return ProviderKeyError(
            "This API key does not have permission to use the required model.",
            request_id=request_id,
        )
    if isinstance(exc, anthropic.BadRequestError) and "credit balance" in message.lower():
        return ProviderKeyError(
            "The account for this API key is out of credit. Add credit and try again.",
            request_id=request_id,
        )
    if isinstance(exc, anthropic.RateLimitError):
        return ProviderRateLimitError(
            "The AI provider is rate limiting this key. Try again in a few minutes.",
            request_id=request_id,
        )
    if (
        isinstance(exc, anthropic.APIStatusError)
        and exc.status_code < 500
        and exc.status_code != 408
    ):
        err = ProviderError(
            f"The AI provider rejected the request: {message}", request_id=request_id
        )
        err.retryable = False
        return err
    return ProviderError("The AI provider is unavailable right now.", request_id=request_id)


def message_content(document: DocumentPayload | None, task: str) -> list[dict[str, Any]]:
    """The user message for one pass: the manual (PDF pages, then the structured view), then
    the task. Also used to count tokens without running a model (scripts/measure_page_images.py).
    """
    if document is None:
        return [{"type": "text", "text": task}]
    blocks: list[dict[str, Any]] = []
    if document.pdf is not None:
        blocks.append(
            {
                "type": "document",
                "source": {
                    "type": "base64",
                    "media_type": "application/pdf",
                    "data": base64.standard_b64encode(document.pdf).decode("ascii"),
                },
            }
        )
    # The structured view is the last stable block: cache everything up to here, so the
    # outline pass and every section pass share one cached copy of the manual.
    blocks.append(
        {
            "type": "text",
            "text": document.view,
            "cache_control": {"type": "ephemeral", "ttl": "1h"},
        }
    )
    blocks.append({"type": "text", "text": task})
    return blocks
