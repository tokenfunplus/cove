# Distinguish phone interaction from background refresh

Date: 2026-12-16

## Decision

Keep the idle and session limits in [ADR 0095](0095-scope-phone-access-to-one-channel.md).
Opening a Mini App and interacting with its active view can renew the idle
timer. SQL, model requests and transfer acknowledgements do not. Protocol 2
reports trusted gestures through a separate port without key or field values.
Older clients that cannot report gestures may reach the idle limit while
using one view.

Only the original channel can recover a short interruption. Suspend the view
watchdog during recovery. Wait for a fully sent call's reply without replaying
it. Reject queued calls and discard a partial SQL call by sequence before
allowing further writes. With an older Mac that cannot retire a partial call,
reopen the view. A disconnected session has no persistent drafts.

## Change detection

Cove SDK 1.18 exposes `sql.dataVersion()` as an opaque comparison token for
one running copy. A dedicated SQLite connection observes commits from both
desktop and phone. Readers can compare tokens around a paged read and reload
if they differ. Replacing the observer invalidates its tokens. This introduces
no application schema changes or new access to database pragmas.
