"use client";

import { useEffect } from "react";

/**
 * Registers the service worker that keeps visited labs loadable offline. Owners only: a lab
 * opened with a room code is on someone else's computer, so nothing is cached there.
 */
export function OfflineCache() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
  return null;
}

/** Deletes cached lab pages, on sign-out and when a shared computer is done with a lab. */
export async function clearOfflineCache() {
  if (typeof caches === "undefined") return;
  await caches.delete("stepwise-pages-v1").catch(() => false);
}

const LOCAL_PREFIXES = ["stepwise:outbox:", "stepwise:timers:"];

/** True while answers typed on this computer haven't reached the server yet. */
export function hasUnsentWork(): boolean {
  try {
    return Object.keys(localStorage).some((k) => k.startsWith("stepwise:outbox:"));
  } catch {
    return false;
  }
}

/**
 * Everything Stepwise keeps on this computer for labs: cached pages, unsent-answer outboxes
 * (empty by the time this runs) and timers. Called when leaving a shared computer.
 */
export async function forgetThisComputer() {
  await clearOfflineCache();
  try {
    for (const key of Object.keys(localStorage)) {
      if (LOCAL_PREFIXES.some((p) => key.startsWith(p))) localStorage.removeItem(key);
    }
  } catch {
    // Storage blocked: nothing was kept.
  }
}

export const UNSENT_MESSAGE =
  "Some answers haven't reached Stepwise yet. Stay connected for a moment, then try again.";
