"""Delivering engine events to the web app over signed webhooks."""

from __future__ import annotations

import logging
import time
from typing import Protocol

import httpx2

from stepwise_engine.schema import EngineEvent, EventEnvelope
from stepwise_engine.signing import HEADER, sign

log = logging.getLogger(__name__)


class EventDeliveryError(Exception):
    pass


class EventSink(Protocol):
    def send(self, event: EngineEvent) -> None: ...


class WebhookSink:
    def __init__(self, url: str, secret: str, *, attempts: int = 6) -> None:
        self._url = url
        self._secret = secret
        self._attempts = attempts
        self._client = httpx2.Client(timeout=30.0)

    def send(self, event: EngineEvent) -> None:
        body = EventEnvelope(event=event).model_dump_json().encode()
        delay = 1.0
        for attempt in range(1, self._attempts + 1):
            try:
                response = self._client.post(
                    self._url,
                    content=body,
                    headers={"Content-Type": "application/json", HEADER: sign(self._secret, body)},
                )
                if response.status_code < 300:
                    return
                if 400 <= response.status_code < 500 and response.status_code not in (408, 429):
                    msg = f"webhook rejected event: {response.status_code} {response.text[:200]}"
                    raise EventDeliveryError(msg)
                log.warning("webhook %s returned %s", event.type, response.status_code)
            except httpx2.HTTPError as exc:
                log.warning("webhook %s failed: %s", event.type, exc)
            if attempt < self._attempts:
                time.sleep(delay)
                delay = min(delay * 2, 30.0)
        msg = f"could not deliver {event.type} event after {self._attempts} attempts"
        raise EventDeliveryError(msg)


class MemorySink:
    """Collects events; used in tests."""

    def __init__(self) -> None:
        self.events: list[EngineEvent] = []

    def send(self, event: EngineEvent) -> None:
        self.events.append(event)
