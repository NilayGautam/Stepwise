"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { api } from "@/lib/api";
import { COMPUTER_POLL_MS } from "@/lib/phone-link";
import type { FieldValue } from "@/lib/values";

import type { PhoneStatus, PhoneUploadInfo } from "@/server/phone";

/** Checked this often while a phone is connected but the computer isn't on a picture step. */
const IDLE_POLL_MS = 30_000;

export const phoneKey = (labId: string) => ["phone", labId] as const;

/**
 * The computer's side of a phone camera link (spec/Tech.md, Phone camera for a session).
 * Polls every 2 s while the computer is on a step with an image input and a phone is connected
 * (or while the QR code is showing), and hands each newly arrived photo to `onArrive` once.
 */
export function usePhone(
  labId: string,
  opts: {
    enabled: boolean;
    onImageStep: boolean;
    waiting: boolean;
    onArrive: (fieldId: string, value: FieldValue, url: string | null) => void;
    /** Called once each time a phone opens the link. */
    onConnected?: () => void;
  },
) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: phoneKey(labId),
    queryFn: () => api<PhoneStatus>(`/api/labs/${labId}/phone`),
    enabled: opts.enabled,
    refetchInterval: (q) => {
      const state = q.state.data?.state;
      if (opts.waiting) return COMPUTER_POLL_MS;
      if (state === "connected") return opts.onImageStep ? COMPUTER_POLL_MS : IDLE_POLL_MS;
      return false;
    },
    refetchIntervalInBackground: false,
  });
  const status: PhoneStatus = useMemo(() => query.data ?? { state: "none" }, [query.data]);

  // Photos already there when the page loaded are in the lab's own state; only new ones arrive.
  const seen = useRef<Set<string> | null>(null);
  const onArrive = useRef(opts.onArrive);
  const onConnected = useRef(opts.onConnected);
  const lastState = useRef<PhoneStatus["state"] | null>(null);
  useEffect(() => {
    onArrive.current = opts.onArrive;
    onConnected.current = opts.onConnected;
  });
  useEffect(() => {
    if (!query.data) return;
    const was = lastState.current;
    lastState.current = query.data.state;
    if (was !== null && was !== "connected" && query.data.state === "connected") {
      onConnected.current?.();
    }
    const uploads = query.data.state === "connected" ? query.data.uploads : [];
    if (seen.current === null) {
      seen.current = new Set(uploads.map((u) => u.id));
      return;
    }
    // Oldest first, so the newest photo for a field wins.
    for (const u of [...uploads].reverse()) {
      if (seen.current.has(u.id)) continue;
      seen.current.add(u.id);
      if (u.value) onArrive.current(u.fieldId, u.value, u.url);
    }
  }, [query.data]);

  const refresh = useCallback(
    () => qc.invalidateQueries({ queryKey: phoneKey(labId) }),
    [qc, labId],
  );

  const createLink = useCallback(async () => {
    const link = await api<{ token: string; path: string }>(`/api/labs/${labId}/phone`, {
      body: {},
    });
    const waiting: PhoneStatus = { state: "waiting", since: new Date().toISOString() };
    qc.setQueryData(phoneKey(labId), waiting);
    return link;
  }, [labId, qc]);

  const disconnect = useCallback(async () => {
    await api(`/api/labs/${labId}/phone`, { method: "DELETE" });
    const none: PhoneStatus = { state: "none" };
    qc.setQueryData(phoneKey(labId), none);
  }, [labId, qc]);

  const uploads: PhoneUploadInfo[] = useMemo(
    () => (status.state === "connected" ? status.uploads : []),
    [status],
  );
  const phoneBlobs = useMemo(
    () => new Set(uploads.flatMap((u) => (u.value ? [u.value.blob] : []))),
    [uploads],
  );

  return { status, phoneBlobs, createLink, disconnect, refresh };
}

export type PhoneLink = ReturnType<typeof usePhone>;
