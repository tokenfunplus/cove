# Hand off a single transfer to iOS Shortcuts

Date: 2026-12-16

This changes the fixed no-input URL in [paired transfers](0100-review-shortcut-transfers-on-a-paired-phone.md).
A trusted phone tap may start a paired receiver instead of the manual receiver.
The Mac returns a random ticket of at least 128 bits only to the approved host.
A second tap passes it as text input to a fixed Morsel Sync shortcut through
the system Shortcuts URL. This crosses the browser boundary. Install the
signed shortcut under its original name and trust the system handler.
The host builds the URL at launch without putting it in the document,
clipboard, storage or Mini App. No health data travels in the URL.

The receiver accepts the ticket as the SSH username for one authenticated
connection within five minutes. A key probe cannot consume it. Manual codes
are invalid in this mode. The fixed command, private Wi-Fi interface, explicit
receipt review and cancellation rules are unchanged. Failed submissions need
a new session. Older shortcuts retain a separate manual flow on phone and Mac.
Only the pinned Morsel Sync Steps file is downloadable in the phone host.
