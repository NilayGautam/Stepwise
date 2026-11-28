# ADR 0009: A phone joins a lab's session by QR code to send photos

Status: accepted and built (2026-11-28)

## Context

Many manuals ask for a photo, a graph, or a sketch, and lab computers rarely have a camera.
Today a student on a lab computer has to photograph their work, get the file onto that computer, and upload it.
Students already carry a phone, and the product already uses QR codes for phone approval (ADR 0006).

## Options

1. **Phone joins the session by QR code, without signing in** (chosen by the product owner).
   The computer shows a QR code; the phone opens a page that can only send images to that lab.
2. **Phone signs in to the student's account** and uploads from the full app.
   Works today, but means signing in on the phone, finding the lab, and finding the right input every time.
3. **Upload by email or a short link typed on the phone.**
   Slower, and email adds a delivery delay and another place the photo is kept.

## Decision

Option 1, with the link treated as a narrow, short-lived capability:

- The token is 32 random bytes; only its hash is stored, and it is bound to one lab and the computer session that created it.
- It grants only: see the lab name and the current image input's label, see its own uploads, and upload images to that lab's image inputs.
- One phone at a time, claimed with a browser-session cookie; a new scan moves the link and ends the old phone.
- It ends with the computer's session, on Disconnect phone, or after 2 hours without activity; uploads are rate-limited per link.
- Both sides poll every 2 seconds only while relevant (the phone while visible, the computer while on an image step), in line with the decision to poll rather than push.

## Consequences

- Students on any computer can attach a photo in seconds, without signing in anywhere.
- Anyone who scans the QR code from the student's screen could send images into that lab until the link ends; they cannot read anything.
  The computer shows which phone is connected and can disconnect it.
- The phone page is a new public surface and needs the same rate limiting and abuse protection as `/join`.
