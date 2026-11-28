export * from "./contract";

import type { EventEnvelope, RenderRequest } from "./contract";

/** Any event the engine sends to the web app. */
export type EngineEvent = EventEnvelope["event"];

/** A value for one field, as the engine's render endpoint accepts it. */
export type FieldValue = RenderRequest["values"][string];
