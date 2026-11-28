# ADR 0008: An outbox and a service worker make the runner work offline

Status: accepted (2026-11-28)

## Context

Lab Wi-Fi drops.
A student typing measurements at the bench must not lose them, and should be able to reopen a lab they already opened.
Some of those computers are shared.

## Decision

- Every change goes into a per-lab outbox in localStorage before it is sent: latest change per item, versioned, resent on reconnect, on an interval, and on the next visit.
- A service worker serves visited lab pages and lab data network-first with a cached fallback, and build assets cache-first.
- The service worker is registered only for signed-in owners, never for a computer using a lab through a room code or phone approval.
- Leaving a shared computer, or signing out, is refused while the outbox has unsent changes, then deletes the cache, outbox, and timers.

## Consequences

- Answers typed offline survive reloads and closed tabs, and arrive once the connection returns.
- A cached page can be stale; the runner merges the outbox over it, and the next online load replaces it.
- Shared computers keep nothing after "Done on this computer".
