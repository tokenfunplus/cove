# Review one photo on a paired phone

This extends [phone grants](0095-scope-phone-access-to-one-channel.md)
and supersedes the paired phone exclusion in
[Mac camera sessions](0109-capture-foreground-mini-app-photos.md).
The [local input tools](0098-approve-phone-input-tools.md) retain their
own approvals and model requirements.

## Approval

The installed copy must declare and hold `camera.capture`. On the Mac,
the user can approve **Phone camera** for that copy on the current
channel. The switch starts off. **Allow All** includes it when available
under [ADR 0123](0123-select-all-mini-app-permissions.md). Eligible
copies show the individual permissions even in the single-copy Launcher
flow. No model, record editing or deletion grant is implied.

The Mac checks the copy at approval, when opening the view and during the
session. A change to the installed generation, revision or release ends
access. Protocol 2 sends `camera: true` only for approved copies and
reports the independent `edit` flag. The SDK requires a document-bound
context from the trusted phone page over the private port. Only a connected
phone page advertising both the flag and the method supports capture.
Older Macs and older phone pages leave the method unavailable.

## Review and delivery

A trusted gesture in the active App can request one still. The phone
page names the recipient and offers its camera or a photo picker.
The sandboxed App has no direct camera or microphone access. The page
requests video only and stops the stream at capture. The user reviews
the JPEG and chooses **Share photo**, **Retake** or **Cancel**. The host
returns at most one JPEG of 1 MiB and 1600 pixels on the longest side.
Original files, filenames, device identifiers and tracks stay outside
the App. The Mac sequence, speech and effect options remain Mac-only.

The review expires after 115 seconds. Losing the active view or connection
discards the request. A native picker can temporarily cover the page while
no camera stream is active. A late result cannot cross into a different
request or document.

Capture sends no image over the channel. Once shared, the App can use
the photo under its other permissions. The SDK exposes `phoneCanEdit`
for save controls. The Mac enforces the record grants on each database
operation, including any App-initiated save. There is no new file RPC,
desktop camera operation, database schema or automatic upload.
