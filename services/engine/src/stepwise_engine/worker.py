"""Queue worker: runs ingest jobs from the Azure Storage Queue.

In production this runs as an Azure Container Apps Job scaled by KEDA on queue length, with
``--once`` (drain the queue, then exit). Locally it runs as a long-lived loop against Azurite.
"""

from __future__ import annotations

import contextlib
import logging
import time

from azure.core.exceptions import ResourceExistsError
from azure.identity import DefaultAzureCredential
from azure.storage.queue import (
    BinaryBase64DecodePolicy,
    BinaryBase64EncodePolicy,
    QueueClient,
    QueueMessage,
)
from pydantic import ValidationError

from stepwise_engine.events import WebhookSink
from stepwise_engine.keys import unwrapper_from_settings
from stepwise_engine.llm.factory import gateway_for
from stepwise_engine.pipeline.process import Deps, run_ingest_job
from stepwise_engine.schema import FailedEvent, FailureCause, IngestJob
from stepwise_engine.settings import Settings
from stepwise_engine.storage import AzureBlobStore

log = logging.getLogger(__name__)

VISIBILITY_SECONDS = 1800  # a job is invisible to other workers while it runs
RETRY_DELAY_SECONDS = 30
MAX_ATTEMPTS = 3


def queue_client(settings: Settings) -> QueueClient:
    encode, decode = BinaryBase64EncodePolicy(), BinaryBase64DecodePolicy()
    if settings.storage_connection_string:
        client = QueueClient.from_connection_string(
            settings.storage_connection_string,
            settings.queue_name,
            message_encode_policy=encode,
            message_decode_policy=decode,
        )
    elif settings.queue_account_url:
        client = QueueClient(
            settings.queue_account_url,
            settings.queue_name,
            credential=DefaultAzureCredential(),
            message_encode_policy=encode,
            message_decode_policy=decode,
        )
    else:
        msg = "Configure STEPWISE_STORAGE_CONNECTION_STRING or STEPWISE_QUEUE_ACCOUNT_URL."
        raise RuntimeError(msg)
    with contextlib.suppress(ResourceExistsError):
        client.create_queue()
    return client


def run_worker(settings: Settings, *, once: bool) -> None:
    queue = queue_client(settings)
    store = AzureBlobStore(settings)
    events = WebhookSink(settings.webhook_url, settings.shared_secret)
    try:
        unwrapper = unwrapper_from_settings(settings)
    except RuntimeError:
        unwrapper = None
        log.warning("no key-encryption key configured; bring-your-own-key jobs will fail")
    deps = Deps(
        store=store,
        events=events,
        gateway_for=lambda creds: gateway_for(creds, settings, unwrapper),
        settings=settings,
    )
    log.info("worker started (once=%s, queue=%s)", once, settings.queue_name)
    while True:
        messages = list(
            queue.receive_messages(max_messages=1, visibility_timeout=VISIBILITY_SECONDS)
        )
        if not messages:
            if once:
                log.info("queue drained; exiting")
                return
            time.sleep(2)
            continue
        for message in messages:
            _handle(queue, message, deps, events)


def _handle(queue: QueueClient, message: QueueMessage, deps: Deps, events: WebhookSink) -> None:
    raw = message.content
    try:
        job = IngestJob.model_validate_json(raw)
    except ValidationError:
        log.exception("dropping malformed job message %s", message.id)
        queue.delete_message(message)
        return
    log.info("processing template %s (attempt %s)", job.template_id, message.dequeue_count)
    try:
        run_ingest_job(job, deps)
    except Exception:
        log.exception("job for template %s failed", job.template_id)
        if (message.dequeue_count or 1) >= MAX_ATTEMPTS:
            try:
                events.send(
                    FailedEvent(
                        template_id=job.template_id,
                        cause=FailureCause.INTERNAL,
                        code="internal",
                        message="Something went wrong on our side. Try again in a few minutes.",
                        retryable=True,
                    )
                )
            finally:
                queue.delete_message(message)
        else:
            queue.update_message(message, visibility_timeout=RETRY_DELAY_SECONDS)
        return
    queue.delete_message(message)
