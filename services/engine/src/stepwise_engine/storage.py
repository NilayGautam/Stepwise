"""Blob storage access. Azure Blob Storage in production, Azurite locally, a directory in tests."""

from __future__ import annotations

from pathlib import Path
from typing import Protocol

from azure.core.exceptions import ResourceNotFoundError
from azure.identity import DefaultAzureCredential
from azure.storage.blob import BlobServiceClient, ContentSettings

from stepwise_engine.settings import Settings


class BlobNotFoundError(Exception):
    pass


class BlobStore(Protocol):
    def read(self, path: str) -> bytes: ...

    def write(self, path: str, data: bytes, content_type: str) -> None: ...

    def exists(self, path: str) -> bool: ...


class AzureBlobStore:
    def __init__(self, settings: Settings) -> None:
        if settings.storage_connection_string:
            service = BlobServiceClient.from_connection_string(settings.storage_connection_string)
        elif settings.blob_account_url:
            service = BlobServiceClient(settings.blob_account_url, DefaultAzureCredential())
        else:
            msg = "Configure STEPWISE_STORAGE_CONNECTION_STRING or STEPWISE_BLOB_ACCOUNT_URL."
            raise RuntimeError(msg)
        self._container = service.get_container_client(settings.blob_container)

    def read(self, path: str) -> bytes:
        try:
            return self._container.download_blob(path).readall()
        except ResourceNotFoundError as exc:
            raise BlobNotFoundError(path) from exc

    def write(self, path: str, data: bytes, content_type: str) -> None:
        self._container.upload_blob(
            path,
            data,
            overwrite=True,
            content_settings=ContentSettings(content_type=content_type),
        )

    def exists(self, path: str) -> bool:
        return self._container.get_blob_client(path).exists()


class LocalBlobStore:
    """A directory-backed store for tests."""

    def __init__(self, root: Path) -> None:
        self.root = root

    def _path(self, path: str) -> Path:
        target = (self.root / path).resolve()
        if not target.is_relative_to(self.root.resolve()):
            msg = "path escapes the store"
            raise ValueError(msg)
        return target

    def read(self, path: str) -> bytes:
        p = self._path(path)
        if not p.exists():
            raise BlobNotFoundError(path)
        return p.read_bytes()

    def write(self, path: str, data: bytes, content_type: str) -> None:
        del content_type
        p = self._path(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    def exists(self, path: str) -> bool:
        return self._path(path).exists()
