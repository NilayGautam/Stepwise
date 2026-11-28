"""The engine's HTTP API, called by the web app with signed requests."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from functools import lru_cache

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response

from stepwise_engine.estimate import estimate
from stepwise_engine.keys import KeyDecryptionError, KeyUnwrapper, unwrapper_from_settings
from stepwise_engine.llm.factory import gateway_for
from stepwise_engine.llm.gateway import ProviderError, ProviderKeyError
from stepwise_engine.render.service import render
from stepwise_engine.schema import (
    ByokCredentials,
    CostEstimateRequest,
    KeyValidationRequest,
    KeyValidationResponse,
    RenderRequest,
)
from stepwise_engine.settings import Settings, get_settings
from stepwise_engine.signing import HEADER, SignatureError, verify
from stepwise_engine.storage import AzureBlobStore, BlobNotFoundError, BlobStore

log = logging.getLogger(__name__)

app = FastAPI(title="Stepwise Document Engine", docs_url=None, redoc_url=None, openapi_url=None)


@lru_cache
def _store() -> BlobStore:
    return AzureBlobStore(get_settings())


@lru_cache
def _unwrapper() -> KeyUnwrapper | None:
    try:
        return unwrapper_from_settings(get_settings())
    except RuntimeError:
        return None


@app.middleware("http")
async def require_signature(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    if request.url.path == "/healthz":
        return await call_next(request)
    body = await request.body()
    try:
        verify(get_settings().shared_secret, body, request.headers.get(HEADER))
    except SignatureError:
        return JSONResponse({"detail": "unauthorized"}, status_code=401)
    return await call_next(request)


# HEAD too: load balancers and wait-on probe health with HEAD.
@app.api_route("/healthz", methods=["GET", "HEAD"])
def healthz() -> dict[str, str]:
    # The end-to-end tests check for the development model before uploading new manuals, so
    # a test run never spends real model credit by accident. Production says nothing more.
    if get_settings().dev_fake_model:
        return {"status": "ok", "model": "dev"}
    return {"status": "ok"}


@app.post("/v1/render")
def render_endpoint(payload: RenderRequest) -> JSONResponse:
    result = render(payload, _store(), get_settings())
    return JSONResponse(result.model_dump(mode="json"))


@app.post("/v1/keys/validate")
def validate_key(payload: KeyValidationRequest) -> JSONResponse:
    settings: Settings = get_settings()
    try:
        gateway = gateway_for(
            ByokCredentials(provider=payload.provider, key=payload.key), settings, _unwrapper()
        )
        gateway.validate_key()
    except KeyDecryptionError as exc:
        result = KeyValidationResponse(ok=False, code="key_decryption", message=str(exc))
    except ProviderKeyError as exc:
        result = KeyValidationResponse(ok=False, code=exc.code, message=str(exc))
    except ProviderError as exc:
        result = KeyValidationResponse(ok=False, code=exc.code, message=str(exc))
    else:
        result = KeyValidationResponse(ok=True)
    return JSONResponse(result.model_dump(mode="json"))


@app.post("/v1/estimate")
def estimate_endpoint(payload: CostEstimateRequest) -> JSONResponse:
    try:
        result = estimate(payload, _store())
    except BlobNotFoundError as exc:
        raise HTTPException(status_code=404, detail="document not found") from exc
    except ProviderKeyError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return JSONResponse(result.model_dump(mode="json"))
