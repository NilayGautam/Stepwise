"""Choose a ModelGateway for a job's credentials."""

from __future__ import annotations

from stepwise_engine.keys import KeyUnwrapper, decrypt_key
from stepwise_engine.llm.anthropic_adapter import AnthropicGateway
from stepwise_engine.llm.dev_fake import DevFakeGateway
from stepwise_engine.llm.gateway import (
    ALLOWLIST,
    ANTHROPIC_MODELS,
    ModelChoice,
    ModelGateway,
    ProviderKeyError,
    Purpose,
)
from stepwise_engine.schema import ByokCredentials, Credentials, Provider
from stepwise_engine.settings import Settings


def pass_models(settings: Settings) -> dict[Purpose, ModelChoice]:
    """The model each pass runs on, from settings; unknown names fail loudly at startup."""
    names: dict[Purpose, str] = {
        "outline": settings.outline_model,
        "section": settings.section_model,
        "figures": settings.figures_model,
    }
    for purpose, name in names.items():
        if name not in ANTHROPIC_MODELS:
            msg = f"Unknown {purpose} model '{name}'. Use one of {sorted(ANTHROPIC_MODELS)}."
            raise ValueError(msg)
    return {purpose: ANTHROPIC_MODELS[name] for purpose, name in names.items()}


def gateway_for(
    credentials: Credentials, settings: Settings, unwrapper: KeyUnwrapper | None
) -> ModelGateway:
    if settings.dev_fake_model:
        return DevFakeGateway()
    if not isinstance(credentials, ByokCredentials):
        # Hosted: Stepwise's own key.
        if settings.anthropic_api_key is None:
            msg = "ANTHROPIC_API_KEY is not configured for hosted processing."
            raise RuntimeError(msg)
        return AnthropicGateway(
            api_key=settings.anthropic_api_key.get_secret_value(), models=pass_models(settings)
        )
    if credentials.provider not in ALLOWLIST:
        msg = "This AI provider is not supported yet. Use an Anthropic key for now."
        raise ProviderKeyError(msg)
    if unwrapper is None:
        msg = "Student API keys are not configured on this server."
        raise RuntimeError(msg)
    api_key = decrypt_key(credentials.key, unwrapper)
    match credentials.provider:
        case Provider.ANTHROPIC:
            return AnthropicGateway(api_key=api_key, models=pass_models(settings))
        case _:
            msg = "This AI provider is not supported yet."
            raise ProviderKeyError(msg)
