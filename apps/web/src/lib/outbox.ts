import type { SpotDecision } from "./spots";

/**
 * The runner's outbox: every change a student makes is written here first, then sent. If the
 * network is down the change stays here (in localStorage, so it survives a reload or a closed
 * tab) and is sent when the connection comes back (spec/Tech.md, Offline-tolerant runner).
 *
 * Only the latest change per item is kept: a value typed three times offline is sent once.
 * Each entry carries a version so a send that finishes after a newer edit doesn't remove it.
 */
export type OutboxKind = "value" | "done" | "confirm" | "spot";
export type OutboxEntry = { kind: OutboxKind; id: string; body: unknown; version: number };
type Snapshot = Readonly<Record<string, OutboxEntry>>;

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

const EMPTY: Snapshot = Object.freeze({});
/** The empty outbox, for server rendering. */
export const NO_PENDING: Snapshot = EMPTY;
export type OutboxSnapshot = Snapshot;
const keyOf = (kind: OutboxKind, id: string) => `${kind}:${id}`;

export class Outbox {
  private snapshot: Snapshot | null = null;
  private readonly listeners = new Set<() => void>();
  private counter = 0;

  constructor(
    private readonly labId: string,
    private readonly storage: Storage | null,
  ) {}

  private get storageKey() {
    return `stepwise:outbox:${this.labId}`;
  }

  /** The pending changes, as a stable object that only changes identity when they change. */
  entries = (): Snapshot => {
    if (this.snapshot) return this.snapshot;
    let parsed: Snapshot = EMPTY;
    try {
      const raw = this.storage?.getItem(this.storageKey);
      if (raw) parsed = JSON.parse(raw) as Snapshot;
    } catch {
      parsed = EMPTY;
    }
    for (const e of Object.values(parsed)) this.counter = Math.max(this.counter, e.version);
    this.snapshot = parsed;
    return parsed;
  };

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private commit(next: Snapshot) {
    this.snapshot = next;
    try {
      if (Object.keys(next).length) this.storage?.setItem(this.storageKey, JSON.stringify(next));
      else this.storage?.removeItem(this.storageKey);
    } catch {
      // Storage full or blocked: the change still lives in memory for this page view.
    }
    for (const l of this.listeners) l();
  }

  /** Record a change; returns the entry to send. */
  put(kind: OutboxKind, id: string, body: unknown): OutboxEntry {
    const entry = { kind, id, body, version: ++this.counter };
    this.commit({ ...this.entries(), [keyOf(kind, id)]: entry });
    return entry;
  }

  /** The server has this version; forget it unless a newer change arrived meanwhile. */
  settle(entry: OutboxEntry) {
    const current = this.entries()[keyOf(entry.kind, entry.id)];
    if (current?.version !== entry.version) return;
    const key = keyOf(entry.kind, entry.id);
    this.commit(Object.fromEntries(Object.entries(this.entries()).filter(([k]) => k !== key)));
  }

  get size() {
    return Object.keys(this.entries()).length;
  }

  values() {
    return pendingValues(this.entries());
  }

  doneSteps() {
    return pendingDone(this.entries());
  }

  confirmations() {
    return pendingConfirmations(this.entries());
  }
}

/** Pending answers, keyed by field id, for showing unsent work after a reload. */
export function pendingValues(snapshot: Snapshot) {
  const out: Record<string, { value: unknown; calculated: boolean }> = {};
  for (const e of Object.values(snapshot)) {
    if (e.kind === "value") out[e.id] = e.body as { value: unknown; calculated: boolean };
  }
  return out;
}

export function pendingDone(snapshot: Snapshot) {
  const out: Record<string, boolean> = {};
  for (const e of Object.values(snapshot)) {
    if (e.kind === "done") out[e.id] = (e.body as { done: boolean }).done;
  }
  return out;
}

export function pendingConfirmations(snapshot: Snapshot) {
  const out: Record<string, boolean> = {};
  for (const e of Object.values(snapshot)) {
    if (e.kind === "confirm") out[e.id] = (e.body as { confirmed: boolean }).confirmed;
  }
  return out;
}

/** True for failures that mean "couldn't reach the server", as opposed to a refusal. */
export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  return error instanceof TypeError;
}

/** Pending "What is this?" answers, keyed by field id; null undoes an answer. */
export function pendingSpots(snapshot: Snapshot) {
  const out: Record<string, SpotDecision | null> = {};
  for (const e of Object.values(snapshot)) {
    if (e.kind === "spot") out[e.id] = (e.body as { decision: SpotDecision | null }).decision;
  }
  return out;
}

type ServerState = {
  values: Record<string, { value: unknown; calculated: boolean; confirmed: boolean }>;
  doneSteps: string[];
  spots: Record<string, SpotDecision>;
};

/**
 * The page's copy of the server's state, after the server accepted one outbox entry.
 *
 * A change sent again after a reload was missing from the state the page loaded with; once it
 * leaves the outbox, it must still show. Applying it here keeps the page's copy equal to what
 * the server now has, without fetching the whole lab again.
 */
export function withSettled<T extends ServerState>(state: T, entry: OutboxEntry): T {
  switch (entry.kind) {
    case "value": {
      const body = entry.body as { value: unknown; calculated: boolean };
      const prev = state.values[entry.id];
      return {
        ...state,
        values: {
          ...state.values,
          [entry.id]: {
            value: body.value,
            calculated: body.calculated,
            confirmed: prev?.confirmed ?? false,
          },
        },
      };
    }
    case "confirm": {
      const { confirmed } = entry.body as { confirmed: boolean };
      const prev = state.values[entry.id];
      return {
        ...state,
        values: {
          ...state.values,
          [entry.id]: {
            value: prev?.value ?? null,
            calculated: prev?.calculated ?? false,
            confirmed,
          },
        },
      };
    }
    case "done": {
      const { done } = entry.body as { done: boolean };
      const others = state.doneSteps.filter((id) => id !== entry.id);
      return { ...state, doneSteps: done ? [...others, entry.id] : others };
    }
    case "spot": {
      const { decision } = entry.body as { decision: SpotDecision | null };
      const spots = Object.fromEntries(
        Object.entries(state.spots).filter(([id]) => id !== entry.id),
      );
      if (decision) spots[entry.id] = decision;
      // "I write here" also confirms the field on the server.
      const confirmed =
        decision === "input"
          ? withSettled(state, { ...entry, kind: "confirm", body: { confirmed: true } }).values
          : state.values;
      return { ...state, spots, values: confirmed };
    }
  }
}
