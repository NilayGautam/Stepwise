"""Provider-agnostic model access.

The pipeline talks to models only through ``ModelGateway``. Each provider has one adapter built on
that provider's official SDK. Providers and models are enabled through ``ALLOWLIST`` only after
they pass the eval suite (``scripts/eval.py``).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Protocol

from pydantic import BaseModel

from stepwise_engine.schema import Provider, Usage

type Effort = Literal["low", "medium", "high", "xhigh", "max"]


@dataclass(frozen=True)
class ModelPricing:
    input_per_mtok: float
    output_per_mtok: float
    cache_read_per_mtok: float
    cache_write_per_mtok: float


@dataclass(frozen=True)
class ModelChoice:
    provider: Provider
    model: str
    pricing: ModelPricing
    # Anthropic's server-side fallback (retries on another model when this one is overloaded).
    # Claude Haiku 5.5 rejects the option.
    server_fallback: bool = True


type Purpose = Literal["outline", "section", "figures"]

# Anthropic models Stepwise can run, priced per million tokens. Cache writes use the 1-hour TTL
# (the manual is cached for the outline and every section pass), billed at 2x input.
ANTHROPIC_MODELS: dict[str, ModelChoice] = {
    "claude-opus-5-5": ModelChoice(
        provider=Provider.ANTHROPIC,
        model="claude-opus-5-5",
        pricing=ModelPricing(
            input_per_mtok=4.0,
            output_per_mtok=20.0,
            cache_read_per_mtok=0.20,
            cache_write_per_mtok=8.0,
        ),
    ),
    "claude-sonnet-5-5": ModelChoice(
        provider=Provider.ANTHROPIC,
        model="claude-sonnet-5-5",
        pricing=ModelPricing(
            input_per_mtok=2.0,
            output_per_mtok=10.0,
            cache_read_per_mtok=0.10,
            cache_write_per_mtok=4.0,
        ),
    ),
    # Prices for prompts up to 100K tokens; manuals' structured views stay well under that.
    "claude-haiku-5-5": ModelChoice(
        provider=Provider.ANTHROPIC,
        model="claude-haiku-5-5",
        pricing=ModelPricing(
            input_per_mtok=0.10,
            output_per_mtok=0.50,
            cache_read_per_mtok=0.01,
            cache_write_per_mtok=0.20,
        ),
        server_fallback=False,
    ),
}


# Provider -> the model Stepwise uses for it. Students pick a provider, never a model.
ALLOWLIST: dict[Provider, ModelChoice] = {
    Provider.ANTHROPIC: ANTHROPIC_MODELS["claude-opus-5-5"],
}

HOSTED = ALLOWLIST[Provider.ANTHROPIC]


@dataclass(frozen=True)
class DocumentPayload:
    """The manual, as the model sees it.

    ``pdf`` carries the original PDF bytes when available (the model gets text and page images).
    ``view`` is Stepwise's structured text view with block ids and candidate markers.
    """

    view: str
    pdf: bytes | None = None


@dataclass(frozen=True)
class ModelRequest[T: BaseModel]:
    system: str
    document: DocumentPayload | None  # None for a pass that needs only the task text
    task: str
    output_type: type[T]
    effort: Effort = "high"
    max_tokens: int = 64000
    # Which pass this is, so each pass can run on its own model (settings: outline_model,
    # section_model, figures_model).
    purpose: Purpose = "section"


@dataclass(frozen=True)
class ModelResult[T: BaseModel]:
    output: T
    usage: Usage


class ProviderError(Exception):
    """Base class for model provider failures."""

    code = "provider_error"
    retryable = True

    def __init__(self, message: str, *, request_id: str | None = None) -> None:
        super().__init__(message)
        self.request_id = request_id


class ProviderKeyError(ProviderError):
    """The API key is invalid, lacks permission, or the account is out of credit."""

    code = "provider_key"
    retryable = False


class ProviderRateLimitError(ProviderError):
    code = "provider_rate_limited"


class ProviderRefusalError(ProviderError):
    code = "provider_refusal"
    retryable = False


class ProviderOutputError(ProviderError):
    """The model returned output that could not be used (truncated or unparseable)."""

    code = "provider_output"


class ModelGateway(Protocol):
    @property
    def choice(self) -> ModelChoice: ...

    def generate[T: BaseModel](self, request: ModelRequest[T]) -> ModelResult[T]: ...

    def validate_key(self) -> None:
        """Make the smallest possible call to prove the key works; raise ProviderKeyError if not."""
        ...


def cost_usd(choice: ModelChoice, usage: Usage) -> float:
    p = choice.pricing
    return round(
        usage.input_tokens / 1e6 * p.input_per_mtok
        + usage.output_tokens / 1e6 * p.output_per_mtok
        + usage.cache_read_tokens / 1e6 * p.cache_read_per_mtok
        + usage.cache_write_tokens / 1e6 * p.cache_write_per_mtok,
        6,
    )
