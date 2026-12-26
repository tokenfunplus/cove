# Approve local photo, OCR and transcription tools on a paired phone

Date: 2026-12-16

## Decision

Extend [interactive phone access](0095-scope-phone-access-to-one-channel.md)
with three independent approvals per copy and channel. Each defaults off.
[ADR 0123](0123-select-all-mini-app-permissions.md) includes available tools
in **Allow All**. The Mac offers only installed, ready local
models for granted capabilities. Check the approved copy and pinned model
before processing and before returning text. A phone cannot select a model
or provider. [Shortcut transfers](0097-review-foreground-phone-transfers.md)
remain independent.

The pairing page owns audio capture. A foreground user action starts the
microphone or selects a recording. Only the transcript goes back to the
sandboxed app. A Mini App can supply a JPEG for recognition or OCR after
approval. The channel accepts one input job per active view, capped at
768 KiB, with a 20-second limit on mono 16 kHz PCM. Cancellation retires
the job. Reconnecting never repeats an interrupted upload.

## Consequences

The user must approve each tool again on a new connection. Apps can store
their own submitted photos and returned text. Capture requires browser
support and permission. Local HTTPS pairing needs a trusted certificate.
