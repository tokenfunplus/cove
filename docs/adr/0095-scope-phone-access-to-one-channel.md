# Scope phone access to one approved channel

Date: 2026-12-15

[ADR 0096](0096-host-phone-pairing-on-the-mac.md) extends this transport with a built-in Local HTTPS mode. The hosted setup below describes Standard.

## Decision

Extend [the Launcher architecture](0001-reuse-teampulse-local-desktop-architecture.md) with one opt-in phone session. [Browser Sessions](0010-reuse-teampulse-browser-session-limits.md) and the Chrome transport keep their existing origin, loopback and credential checks. The Launcher alone can start or approve a session over its authenticated control path. A new session starts with no access.

The Local Service starts a separate copy of its executable in phone transport mode. The helper runs as the current user with a minimal environment and private pipes. It receives the pairing origin and interface name. This arrangement limits the protocol surface. The helper remains trusted code with the operating system privileges of the user.

The helper posts encrypted WebRTC signaling to a dedicated page and mailbox in Cove Web. The default HTTPS origin is `https://www.hicove.io`. An operator can use a private HTTPS site with the same contract. The QR fragment carries a random room ID, a 256-bit secret and the Mac's SHA-256 DTLS fingerprint. HKDF-SHA256 derives separate offer and answer keys with the room ID as salt. AES-256-GCM uses a fresh 96-bit nonce. The browser removes the fragment immediately, verifies the offer fingerprint and connects with a reliable ordered data channel. One candidate-free answer consumes the invitation. At most one phone can reach the six-digit comparison step. The Mac approves only the current attempt, channel and displayed code.

Bind ICE Lite to a private IPv4 address on the selected Wi-Fi interface. The Darwin socket is interface-bound and checks peer addresses in both directions. The phone initiates ICE checks. No TURN or external STUN server is configured. A direct path is required. This constrains routing and provides no proof of physical proximity. Session termination invalidates the channel. Each new channel requires approval.

## Authority

- Chat issues an in-memory lease for a fresh Chat conversation on the first send attempt. The phone supplies text and a request identifier. Chat fixes the local model, omits workspace prompts and blocks desktop sends, retries and Project moves into that thread while leased. Deletion and history clearing revoke the grant. Takeover cancels running work before opening the saved thread. The [existing Chat classification](0092-identify-browser-conversations-in-history.md) stays intact.
- The Launcher enumerates enabled Mini App copies without pending upgrades when the invitation is created. Each begins unchecked. **Allow All** expands to the exact visible instance IDs and the eligible per-copy permissions described in [ADR 0123](0123-select-all-mini-app-permissions.md). No wildcard or stored preference is accepted. Reject duplicate or unknown IDs. Revalidate the generation, revision and release on approval, on use and during the session. Changing an approved copy's identity or settings ends the grant. Installing another App cannot expand it.
- Either Chat or Mini Apps can be granted independently. An App with the existing Chat attachment permission can propose text when Chat is allowed. The user confirms before the client appends an unsent draft. A phone with both grants can submit content it has already received.
- The Launcher refreshes a ten-second lease. Sessions end on loss of the helper, Mac lock, sleep, session switch, Wi-Fi path change, closure, 15 minutes of inactivity or two hours total. A short network interruption can recover only on the same channel. Chat reconciles saved content after interruption. The app does not persist a pairing or restore it after restart.

## Interactive Mini Apps

This supersedes the [original read-only proposal](../phone-access-plan.md). It extends [the App-owned interface](0074-run-app-owned-mini-app-interfaces.md) and [Chrome surface](0085-open-mini-apps-in-the-chrome-side-panel.md) to a remote browser with an explicitly writable per-copy grant. The grant covers reading, editing and deleting app records. Users must trust the phone and installed code. UI controls inside the App are not an authorization boundary.

The Mac issues fresh opaque handles. A single active view receives the installed page, packaged assets and SDK through bounded, acknowledged windows on the ordered channel. The pairing page never parses package HTML. A separate [sandboxed document](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox) has an opaque origin, scripts only, no network fetches and a dedicated message port. The host supplies the view and handle and accepts only supported operations. Closing the frame discards the port. CSP cannot guarantee isolation of malicious code from every network mechanism. Only run trusted apps.

A phone can submit SQL for the selected copy. The App runtime uses the store lifecycle lock and checks the exact migration history on startup. Only the Mac applies migrations. Persistence uses a private connection with a default-deny [SQLite authorizer](https://sqlite.org/c3ref/set_authorizer.html), a VM budget, statement limits and a read-only connection for queries. Ordinary writes run in a transaction. Schema changes, attached databases, system tables, reserved metadata, views, triggers and virtual tables are excluded. The pinned SQLite driver's callback ABI must be retested on driver upgrades. No generic desktop API, file access, model task, speech or install method is exposed. A missing write acknowledgment requires checking the saved data before retrying.

## Extension for local generation and narration

This extends the original model and speech exclusion above and the playback approvals in [ADR 0079](0079-add-user-mediated-app-host-tools.md). The Mac can separately approve text generation and managed narration for each shared copy. Both default off and are included in **Allow All** when eligible. Only declared capabilities already granted to that copy with ready local models are eligible. The invitation pins the effective text model and speech configuration. Check the copy and relevant settings at admission and before delivery. Both generation methods use the local-only Chat execution path from [ADR 0084](0084-follow-chat-models-in-mini-apps.md). The phone cannot select a provider, submit a destination or enable a persistent speech grant.

The trusted phone page owns a foreground audio context enabled by a tap. The SDK receives playback states. Only the host receives the synthesized WAV. Closing the view cancels outstanding work and stops playback. Views use independent bounded windows for database responses, text, narration and packaged music. Task IDs are scoped to the view. The channel actor discards stale completions. A supporting client negotiates deferred MP3 loading and may select only an exact packaged track in its view snapshot. Older clients still receive the complete bundle. These changes leave the database authorizer and signaling mailbox unchanged.

## Consequences and rollout

The hosted site and its deployment pipeline are trusted with the client code. Static page delivery shares the website origin, with separate response headers and no account middleware, analytics or application layout. The mailbox sees connection metadata and ciphertext. A compromised page can read displayed content. A trusted local HTTPS origin removes the hosted dependency. See [phone setup](../phone-access.md) and [privacy](../privacy.md).

A real-device compatibility pass on iPhone Safari and Android Chrome, local network permission handling and signed Mac builds remains a release gate. Disable pairing by removing the menu entry and control route or rolling back the client. The desktop store has no new schema. The temporary mailbox table is independent of chat data.
