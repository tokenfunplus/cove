# Review Shortcut transfers on a paired phone

Date: 2026-12-16

This extends [foreground transfers](0097-review-foreground-phone-transfers.md)
to the trusted Local HTTPS phone host. The Mac can authorize a specific local-only
copy to open five-minute Wi-Fi transfers for this connection. The grant is
separate from database and model access. **Allow All** includes the grant when
available under [ADR 0123](0123-select-all-mini-app-permissions.md). The single-copy
shortcut in the local-only Launcher lists every additional permission before
approval and leaves Chat off.

A Mini App can ask for the host dialog through `health.receive`. The trusted
page starts a receiver only on a separate tap. The code, fingerprint, progress
and receipt remain in the host. The fixed Morsel Steps URL contains no input
or credentials. The user authorizes the iOS shortcut and explicitly shares an
exact receipt before the Mini App can review and save it. Closing the view,
revocation, a changed receipt or expiry discards pending data.

While the receiver is active, iOS may suspend Safari. The same channel may
resume until the transfer deadline. The normal 35-second silence limit still
applies outside the transfer. This does not renew the idle lease, restore
a closed connection, or replay a write. Mac lock and network changes continue
to end the session. Older clients retain the Mac transfer workflow.
