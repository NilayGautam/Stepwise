# ADR 0006: Room codes and a secret question open one lab on a shared computer

Status: accepted (2026-11-27)

## Context

Many students do their lab on a lab computer they don't own.
Signing in to their account there exposes the whole Lab Locker, risks a saved session left behind, and is slow.
They need to open one lab there, finish it, and download the filled manual.

## Options

1. **Room code plus secret question** (chosen by the product owner).
   The owner creates a code for a lab and writes a question only they can answer.
   Works from anywhere, even with no phone at hand.
2. **Approve the computer from a signed-in phone.**
   The lab computer shows a short code; the student approves it on their phone.
   Nothing reusable is ever typed on the shared computer, but it needs the phone.
3. **Shared-computer sign-in only.**
   Normal sign-in that keeps nothing after the browser closes; still exposes the whole account for the visit.

## Decision

Option 1, with these safeguards, since the code and answer together act as a reusable credential for one lab:

- Access is scoped to one lab and excludes everything account-level (spec/Tech.md, Room codes).
- High-entropy codes, an scrypt-hashed answer that can't appear in the question, a lock after 5 wrong answers, and per-IP rate limits.
- Browser-session cookies that also expire server-side after 12 hours, a "Done on this computer" button, and owner-side sign-out of each computer.
- Rooms expire after 30 days; any change to the secret signs out every joined computer.

## Consequences

- Students can finish and download on any computer without signing in.
- Whoever learns both the code and the answer can edit that lab until the room changes or expires.
  The lab page tells owners to pick an answer others can't guess or look up.
- Phone approval (option 2) was added in v2 as a second way to join (spec/Tech.md, Room codes): both end in the same one-lab session, recorded with how the computer got in.
