# Review foreground transfers from iOS Shortcuts

Date: 2026-12-16

## Decision

Keep [interactive phone access](0095-scope-phone-access-to-one-channel.md)
and [local HTTPS pairing](0096-host-phone-pairing-on-the-mac.md) separate
from an iOS shortcut. A browser pairing does not authorize Apple Health.
The Launcher can restrict its pairing panel to Local HTTPS with
`COVE_PHONE_LOCAL_ONLY=1`. `COVE_START_IN_APPS=1` opens Mini Apps on launch.

An installed page or panel with external AI disabled can request
`health.receive` after user activation. Mac approval opens a five-minute
receiver on the private Wi-Fi IPv4 address. Desktop HTTP stays on loopback.
The host displays the SSH fingerprint and a fresh eight-digit code. The
first authenticated phone key binds the session. Only the fixed
`cove-health-v1` command can submit a bounded summary or a JPEG. No shell,
port forwarding, background access or general App networking is provided.

The host binds progress and the final share to the owner, copy, generation,
revision and request. Progress includes received field names and a receipt
number. Only the explicitly approved receipt can release data to the App.
Late arrivals invalidate approval. Cancellation, expiry, configuration
changes, upgrade or removal discard pending data. The App must review an
unreadable date and can save the returned summary separately. A known
different day is rejected.

## Compatibility

Detect `health.receive` through the SDK and `imageInput` through the host
context. An App may offer a bounded PNG to the existing local recognition
review. The user can replace it, cancel or choose a local model and share
the answer. No new phone model grant is implied. In a paired browser,
`phone` and `connected` in the context describe the active channel. Temporary
interruption rejects new requests without resending writes on recovery.
An interrupted in-flight operation may require reopening the App to inspect
the saved state.
