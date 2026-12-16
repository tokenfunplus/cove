# Recover the approved phone channel for five minutes

Date: 2026-12-16

This changes the interruption limits in [phone access](0095-scope-phone-access-to-one-channel.md)
and [foreground transfers](0100-review-shortcut-transfers-on-a-paired-phone.md).
The Mac advertises a five-minute silence limit after approval. Both transports
allow the original channel to recover within that limit. Previous Macs keep
their former heartbeat and transfer deadlines. The fifteen-minute user idle
limit, two-hour session maximum, Launcher lease and individual transfer
deadlines still apply.

A cached phone document retains its port. On restoration or Wi-Fi recovery
the host pauses new writes until the Mac echoes the current probe sequence.
No operation is replayed. The Mac may wait for an unavailable Wi-Fi interface
after approval. Its sockets remain bound and a changed address or replacement
path still terminates access. Closing the window, locking or sleeping the Mac,
revoking permissions or losing the channel requires a new pairing. No
credentials, draft data or approvals are persisted for reconnection.

When the Mac knows why access ended, it records a fixed reason in the current
session status and can send that reason to the closing channel. Revocation
does not wait for a reply. If the transport cannot deliver a reason, the phone
reports the observed failure and directs the user to the pairing window.

Local HTTPS extends the [signaling routes](0096-host-phone-pairing-on-the-mac.md)
with a same-origin POST to `/phone/restart`. Only the approved phone receives
the in-memory recovery token. The original WebRTC peer can restart ICE with
the same DTLS fingerprints and a single data channel. The Mac rejects phone
candidates and reuses the last answer for an exact retry. This cannot reopen
the one-use invitation, renew a grant, or send app operations over HTTPS.
