"""Command line entry point: ``stepwise-engine serve | worker | export-schema | dev-keys``."""

from __future__ import annotations

import argparse
import contextlib
import json
import logging
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from stepwise_engine.schema import ContractRoot


def export_schema(out: Path) -> None:
    schema = ContractRoot.model_json_schema(mode="serialization")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(schema, indent=2, sort_keys=True) + "\n")


def dev_keys() -> None:
    """Print a fresh RSA key pair for local development, as env lines for engine and web."""
    key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    private = key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ).decode()
    public = (
        key.public_key()
        .public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
        .decode()
    )
    print("# services/engine/.env")
    print(f'STEPWISE_KEK_PRIVATE_KEY_PEM="{private.strip().replace(chr(10), chr(92) + "n")}"')
    print("# apps/web/.env.local")
    print(f'KEK_PUBLIC_KEY_PEM="{public.strip().replace(chr(10), chr(92) + "n")}"')


def dev_setup(origin: str) -> None:
    """Create the container and queue in local Azurite and allow browser uploads from the app."""
    from azure.core.exceptions import ResourceExistsError  # noqa: PLC0415
    from azure.storage.blob import BlobServiceClient, CorsRule  # noqa: PLC0415

    from stepwise_engine.settings import get_settings  # noqa: PLC0415
    from stepwise_engine.worker import queue_client  # noqa: PLC0415

    settings = get_settings()
    if not settings.storage_connection_string:
        msg = "dev-setup needs STEPWISE_STORAGE_CONNECTION_STRING (Azurite)."
        raise SystemExit(msg)
    service = BlobServiceClient.from_connection_string(settings.storage_connection_string)
    with contextlib.suppress(ResourceExistsError):
        service.create_container(settings.blob_container)
    service.set_service_properties(
        cors=[
            CorsRule(
                allowed_origins=[origin],
                allowed_methods=["GET", "PUT", "HEAD", "OPTIONS"],
                allowed_headers=["*"],
                exposed_headers=["*"],
                max_age_in_seconds=3600,
            )
        ]
    )
    queue_client(settings)
    print(f"Azurite ready: container '{settings.blob_container}', queue '{settings.queue_name}'.")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="stepwise-engine")
    sub = parser.add_subparsers(dest="command", required=True)
    serve = sub.add_parser("serve", help="run the HTTP API")
    serve.add_argument("--host", default="127.0.0.1")
    serve.add_argument("--port", type=int, default=8787)
    serve.add_argument("--reload", action="store_true")
    worker = sub.add_parser("worker", help="run the ingest queue worker")
    worker.add_argument("--once", action="store_true", help="exit when the queue is empty")
    schema = sub.add_parser("export-schema", help="write the contract JSON Schema")
    schema.add_argument("out", type=Path)
    sub.add_parser("dev-keys", help="print a development key pair for student API keys")
    setup = sub.add_parser("dev-setup", help="prepare local Azurite storage")
    setup.add_argument("--origin", default="http://localhost:3100")
    args = parser.parse_args(argv)

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    # The Azure SDK logs every HTTP request at INFO; keep only its warnings.
    logging.getLogger("azure").setLevel(logging.WARNING)
    match args.command:
        case "serve":
            import uvicorn  # noqa: PLC0415

            uvicorn.run(
                "stepwise_engine.api:app", host=args.host, port=args.port, reload=args.reload
            )
        case "worker":
            from stepwise_engine.settings import get_settings  # noqa: PLC0415
            from stepwise_engine.worker import run_worker  # noqa: PLC0415

            run_worker(get_settings(), once=args.once)
        case "export-schema":
            export_schema(args.out)
        case "dev-keys":
            dev_keys()
        case "dev-setup":
            dev_setup(args.origin)
        case _:
            parser.print_help()
            sys.exit(2)


if __name__ == "__main__":
    main()
