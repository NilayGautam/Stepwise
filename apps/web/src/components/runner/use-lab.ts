"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { api, errorMessage, keys } from "@/lib/api";
import { flattenSteps, type LabState, type StoredValue } from "@/lib/lab-types";
import {
  isNetworkError,
  NO_PENDING,
  Outbox,
  pendingConfirmations,
  pendingDone,
  pendingSpots,
  pendingValues,
  withSettled,
  type OutboxEntry,
} from "@/lib/outbox";
import { applySpotDecisions, openSpots, type SpotDecision } from "@/lib/spots";
import type { FieldValue } from "@/lib/values";

export type SaveState = "idle" | "saving" | "saved" | "error" | "offline";

const DEBOUNCE_MS = 600;

/**
 * Runner state. The student's local edits always win over server data. Every change goes through
 * the outbox (lib/outbox.ts): recorded in this browser first, then sent per item, debounced and in
 * order, and resent after a lost connection. Server polling (while processing) only adds steps.
 */
export function useLab(initial: LabState) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: keys.lab(initial.id),
    queryFn: () => api<LabState>(`/api/labs/${initial.id}`),
    initialData: initial,
    refetchInterval: (q) => (q.state.data?.status === "processing" ? 2500 : false),
  });
  const lab = query.data;
  const readOnly = lab.status === "finished" || lab.status === "failed";

  // Changes go to the outbox first (localStorage), then to the server; anything the server hasn't
  // confirmed yet shows from the outbox, so work typed offline survives a reload.
  const outbox = useMemo(
    () => new Outbox(initial.id, typeof window === "undefined" ? null : window.localStorage),
    [initial.id],
  );
  const pending = useSyncExternalStore(outbox.subscribe, outbox.entries, () => NO_PENDING);

  // The student's "What is this?" answers reshape the lab: a hidden space leaves its steps, and a
  // space turned into a picture becomes an image input (lib/spots.ts).
  const [spotEdits, setSpotEdits] = useState<Record<string, SpotDecision | null>>({});
  const spots = useMemo(() => {
    const merged = { ...lab.spots, ...pendingSpots(pending), ...spotEdits };
    return Object.fromEntries(
      Object.entries(merged).filter((e): e is [string, SpotDecision] => e[1] !== null),
    );
  }, [lab.spots, pending, spotEdits]);
  const rawSections = lab.template?.sections;
  const decided = useMemo(() => applySpotDecisions(rawSections ?? [], spots), [rawSections, spots]);
  const unsure = useMemo(() => openSpots(rawSections ?? [], spots), [rawSections, spots]);
  const steps = useMemo(() => flattenSteps(decided.sections), [decided]);

  // Local edits, kept in a ref for sending and in state for rendering.
  const editsRef = useRef<Record<string, StoredValue>>({});
  const [edits, setEdits] = useState<Record<string, StoredValue>>({});
  const values = useMemo(() => {
    const merged: Record<string, StoredValue> = { ...lab.values };
    for (const [id, v] of Object.entries(pendingValues(pending))) {
      merged[id] = {
        value: v.value as FieldValue | null,
        calculated: v.calculated,
        confirmed: merged[id]?.confirmed ?? false,
      };
    }
    for (const [id, confirmed] of Object.entries(pendingConfirmations(pending))) {
      merged[id] = {
        value: merged[id]?.value ?? null,
        calculated: merged[id]?.calculated ?? false,
        confirmed,
      };
    }
    return { ...merged, ...edits };
  }, [lab.values, pending, edits]);

  const [localImages, setLocalImages] = useState<Record<string, string>>({});
  const imageUrls = useMemo(
    () => ({ ...lab.imageUrls, ...localImages }),
    [lab.imageUrls, localImages],
  );

  const [doneEdits, setDoneEdits] = useState<Record<string, boolean>>({});
  const done = useMemo(() => {
    const set = new Set(lab.doneSteps);
    for (const [id, isDone] of Object.entries({ ...pendingDone(pending), ...doneEdits })) {
      if (isDone) set.add(id);
      else set.delete(id);
    }
    return set;
  }, [lab.doneSteps, pending, doneEdits]);

  const [sendState, setSendState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [offline, setOffline] = useState(false);
  const saveState: SaveState = offline && Object.keys(pending).length > 0 ? "offline" : sendState;
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const chains = useRef(new Map<string, Promise<void>>());
  const inflight = useRef(0);

  /** Send one outbox entry, in order with earlier sends of the same item. */
  const send = useCallback(
    (entry: OutboxEntry) => {
      const run = async () => {
        // A newer change to the same item replaces this one; send only the latest.
        const latest = outbox.entries()[`${entry.kind}:${entry.id}`];
        if (latest?.version !== entry.version) return;
        inflight.current++;
        setSendState("saving");
        try {
          const path = { value: "values", done: "steps", confirm: "confirm", spot: "spots" }[
            entry.kind
          ];
          await api(`/api/labs/${initial.id}/${path}/${entry.id}`, {
            method: "PUT",
            body: entry.body,
          });
          // The server has it now; the page's copy of the server state must too, or a change
          // resent after a reload would vanish from view once it leaves the outbox.
          qc.setQueryData<LabState>(keys.lab(initial.id), (old) =>
            old ? withSettled(old, entry) : old,
          );
          outbox.settle(entry);
          setOffline(false);
          inflight.current--;
          if (inflight.current === 0) setSendState("saved");
          if (entry.kind === "done") void qc.invalidateQueries({ queryKey: ["locker"] });
        } catch (error) {
          inflight.current--;
          if (isNetworkError(error)) {
            // Kept in the outbox; sent again when the connection is back.
            setOffline(true);
            setSendState("idle");
            return;
          }
          // The server refused it (for example, the lab was finished elsewhere): drop it.
          outbox.settle(entry);
          setSendState("error");
          toast.error(errorMessage(error), { id: `save-${entry.kind}-${entry.id}` });
        }
      };
      const key = `${entry.kind}:${entry.id}`;
      const prev = chains.current.get(key) ?? Promise.resolve();
      const next = prev.then(run, run);
      chains.current.set(key, next);
      return next;
    },
    [initial.id, outbox, qc],
  );

  /** Try everything still in the outbox. */
  const resend = useCallback(async () => {
    await Promise.all(Object.values(outbox.entries()).map((e) => send(e)));
  }, [outbox, send]);

  // Resend unsent work on load, when the connection returns, and every 15 seconds while any
  // is waiting.
  useEffect(() => {
    void resend();
    const onOnline = () => void resend();
    window.addEventListener("online", onOnline);
    const interval = window.setInterval(() => {
      if (outbox.size > 0) void resend();
    }, 15_000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.clearInterval(interval);
    };
  }, [outbox, resend]);

  const edit = useCallback(
    (fieldId: string, change: (prev: StoredValue | undefined) => StoredValue) => {
      const next = change(editsRef.current[fieldId] ?? values[fieldId]);
      editsRef.current = { ...editsRef.current, [fieldId]: next };
      setEdits(editsRef.current);
      return next;
    },
    [values],
  );

  /** Answer "What is this?" for an unsure space, or undo the answer with null. */
  const decide = useCallback(
    async (fieldId: string, decision: SpotDecision | null) => {
      setSpotEdits((prev) => ({ ...prev, [fieldId]: decision }));
      if (decision === "input") {
        edit(fieldId, (prev) => ({
          value: prev?.value ?? null,
          calculated: prev?.calculated ?? false,
          confirmed: true,
        }));
      }
      await send(outbox.put("spot", fieldId, { decision }));
    },
    [edit, outbox, send],
  );

  // Filling an unsure space answers "What is this?": a picture says it holds a picture, and
  // anything else says the student writes there. The answer can still be changed from the menu.
  const spotFields = useMemo(
    () =>
      new Set((rawSections ?? []).flatMap((s) => s.fields.filter((f) => f.spot).map((f) => f.id))),
    [rawSections],
  );
  const answerByFilling = useCallback(
    (fieldId: string, value: FieldValue | null) => {
      if (value === null || !spotFields.has(fieldId) || spots[fieldId]) return;
      const picture = typeof value === "object" && "blob" in value;
      void decide(fieldId, picture ? "image" : "input");
    },
    [decide, spotFields, spots],
  );

  const setValue = useCallback(
    (
      fieldId: string,
      value: FieldValue | null,
      opts: { calculated?: boolean; immediate?: boolean } = {},
    ) => {
      const next = edit(fieldId, (prev) => ({
        value,
        calculated: opts.calculated ?? false,
        confirmed: prev?.confirmed ?? false,
      }));
      answerByFilling(fieldId, value);
      // Recorded right away, so nothing is lost if the page closes before the debounce.
      const entry = outbox.put("value", fieldId, {
        value: next.value,
        calculated: next.calculated,
      });
      const existing = timers.current.get(fieldId);
      if (existing) clearTimeout(existing);
      if (opts.immediate) {
        timers.current.delete(fieldId);
        void send(entry);
        return;
      }
      setSendState("saving");
      timers.current.set(
        fieldId,
        setTimeout(() => {
          timers.current.delete(fieldId);
          void send(entry);
        }, DEBOUNCE_MS),
      );
    },
    [answerByFilling, edit, outbox, send],
  );

  /** Send everything pending now (before finishing). */
  const flush = useCallback(async () => {
    for (const [id, timer] of timers.current) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    await resend();
    await Promise.all([...chains.current.values()]);
  }, [resend]);

  const confirm = useCallback(
    async (fieldId: string, confirmed: boolean) => {
      edit(fieldId, (prev) => ({
        value: prev?.value ?? null,
        calculated: prev?.calculated ?? false,
        confirmed,
      }));
      await send(outbox.put("confirm", fieldId, { confirmed }));
    },
    [edit, outbox, send],
  );

  const markDone = useCallback(
    async (stepId: string, value: boolean) => {
      setDoneEdits((prev) => ({ ...prev, [stepId]: value }));
      await send(outbox.put("done", stepId, { done: value }));
    },
    [outbox, send],
  );

  const stepTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const rememberStep = useCallback(
    (stepId: string) => {
      clearTimeout(stepTimer.current);
      stepTimer.current = setTimeout(() => {
        void api(`/api/labs/${initial.id}`, {
          method: "PATCH",
          body: { currentStepId: stepId },
        }).catch(() => undefined);
      }, 800);
    },
    [initial.id],
  );

  const setImageUrl = useCallback((fieldId: string, url: string) => {
    setLocalImages((p) => ({ ...p, [fieldId]: url }));
  }, []);

  const refresh = useCallback(
    () => qc.invalidateQueries({ queryKey: keys.lab(initial.id) }),
    [qc, initial.id],
  );

  /**
   * A value saved somewhere else, such as a photo from a connected phone: show it now without
   * sending it back. It is newer than any unsent change to the same field, which is dropped.
   */
  const acceptRemote = useCallback(
    (fieldId: string, value: FieldValue | null, imageUrl?: string) => {
      const timer = timers.current.get(fieldId);
      if (timer) clearTimeout(timer);
      timers.current.delete(fieldId);
      const unsent = outbox.entries()[`value:${fieldId}`];
      if (unsent) outbox.settle(unsent);
      edit(fieldId, (prev) => ({ value, calculated: false, confirmed: prev?.confirmed ?? false }));
      if (imageUrl) setLocalImages((p) => ({ ...p, [fieldId]: imageUrl }));
      answerByFilling(fieldId, value);
    },
    [answerByFilling, edit, outbox],
  );

  return {
    lab,
    /** The lab's sections after the student's "What is this?" answers. */
    sections: decided.sections,
    /** Spaces the student said are not inputs, so they can be restored. */
    hidden: decided.hidden,
    /** Unsure spaces not answered yet. */
    unsure,
    spots,
    decide,
    steps,
    readOnly,
    values,
    imageUrls,
    setImageUrl,
    done,
    saveState,
    setValue,
    flush,
    confirm,
    markDone,
    rememberStep,
    refresh,
    acceptRemote,
  };
}

export type LabRunner = ReturnType<typeof useLab>;
