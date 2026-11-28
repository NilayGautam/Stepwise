# Architecture decision records

Every non-trivial decision that changes the spec is recorded here (spec/Tech.md, Conventions).

| ADR | Decision |
| --- | --- |
| [0001](0001-anchors-come-from-deterministic-ingest.md) | Answer locations come from deterministic ingest, never from the model |
| [0002](0002-student-api-keys-use-asymmetric-envelope-encryption.md) | Student API keys use asymmetric envelope encryption |
| [0003](0003-progressive-processing-with-checkpoints.md) | Progressive processing with frozen, checkpointed sections |
| [0004](0004-pdf-form-fields-stay-form-fields.md) | Fillable PDF fields are filled, not flattened |
| [0005](0005-development-stand-in-for-the-model.md) | A deterministic development stand-in for the model |
| [0006](0006-room-codes-for-shared-computers.md) | Room codes and a secret question open one lab on a shared computer |
| [0007](0007-scanned-manuals-ocr-and-raster-anchors.md) | Scanned manuals use OCR for words and the page image for answer spaces |
| [0008](0008-offline-outbox-and-service-worker.md) | An outbox and a service worker make the runner work offline |
| [0009](0009-phone-camera-links.md) | A phone joins a lab's session by QR code to send photos |
| [0010](0010-spot-decisions-stay-per-lab.md) | Students resolve unsure answer spaces, and their decisions stay in their lab |
