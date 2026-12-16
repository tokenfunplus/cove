# Return to local phone pairing from the same tab

This extends ADR 0096 and ADR 0103 for local HTTPS. After approval the Mac
and phone host retain a separate random invitation lookup key in memory for
up to four hours. No access, app content or automatic approval follows it.

After an interruption or closing the pairing window, the Launcher must open
a fresh invitation. Only on the same interface, certificate and reused port
can the previous tab ask for that invitation once via same-origin POST to
/phone/rejoin. The browser reloads into the normal encrypted exchange and
the Mac must compare and approve again. Losing the tab, declining access,
disconnecting explicitly, changing identity or restarting Cove requires QR
pairing. Forgetting the tab clears the key. No extra listener stays open.
