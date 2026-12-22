# Phone access for Cove for Mac

Original proposal. [ADR 0096](adr/0096-host-phone-pairing-on-the-mac.md) adds the built-in Local HTTPS mode. See [the implemented preview](phone-access.md) and [ADR 0095](adr/0095-scope-phone-access-to-one-channel.md) for the current transport, website trust boundary and interactive Mini App grants. The implemented per-copy read and write decision supersedes the original read-only proposal below. [The two-screen prototype](prototypes/phone-access/index.html) simulates both devices with sample text and a decorative QR pattern. It makes no network requests.

## The first five minutes

Read a saved highlight from the sofa, ask your Mac about it and continue at your desk. Your Mac runs the model and keeps the conversation and Mini App data. Your phone needs its camera and Safari or Chrome. You need no account or mobile app.

1. Choose **Pair a Phone…** in the Cove menu on an unlocked Mac. Cove checks for compatible Mini Apps and installed **On this Mac** chat models. Apps can work without a model. If neither is available, offer setup on the Mac first.
2. Cove shows a QR code for two minutes. The panel says **Use the same Wi-Fi. Internet is needed to connect. Chats are saved on this Mac.** Scan with the system camera. The web page asks you to tap **Connect** and explains any local network permission request.
3. Compare six digits on both screens. On the Mac select **New chat** with a specific local model, **Reading Inbox** with a specific installed copy, or both. Each App starts unchecked. Choose **Allow Once**. Mismatched digits or an unexpected request mean **Reject**.
4. The phone shows only approved features. Browse **Mini Apps → Reading Inbox**, select a highlight and choose **Preview in Chat** if Chat is allowed. Review the text before sending. Read the streaming answer, stop it or ask a follow-up.
5. The menu shows **Phone Connected**. **Continue on Mac** ends phone access and opens the saved thread in the Chat Surface. **Disconnect** ends access and leaves saved data in place. A new pairing needs fresh permission.

The Mac must stay awake and unlocked. Both devices must be able to reach each other directly. Shared Wi-Fi names alone establish neither reachability nor identity.

## Product scope

| Priority | User action | Scope and completion rule |
| --- | --- | --- |
| First release | Ask the Mac from a phone | One phone tab, one new text Conversation, one Mac-selected managed model. No change to the Active Model Set. |
| First release | Use Reading Inbox | Page through highlights from one approved copy. Read-only access, with an optional explicit handoff to an unsent chat draft. |
| First release | Resume at the desk | Release the phone grant before enabling desktop edits. Preserve completed turns. Explain if a running answer will stop. |
| Next | Save a clipping or review a flashcard | Enable a reviewed write action per copy. Show where the change will land, confirm and save once. The same copy on the Mac reflects it. |
| Next | Open more Mini Apps | Reuse compatible narrow panel layouts after sandbox and permission parity tests. Keep incompatible copies available on the Mac. |
| Next | Send a draft to Quick Panel | Preview selected phone text on both screens. Import only after acceptance on the Mac. Sending still requires a separate action in Quick Panel. |
| Next | Take an answer with me | From a Mac answer, explicitly share a read-only snapshot of its visible text. Preview the exact content, exclude surrounding turns and expire the view separately. |
| Later | Use the phone as a scanner | Review a single chosen image, strip metadata, bound decoded size and perform OCR locally. Require a separate permission and a Mac draft review. |

Each later feature needs a separate grant. Leave remembered devices, remote internet access, full history sync, cloud Providers, arbitrary App execution on the phone, web browsing, file access and desktop control outside the first release.

## How the connection works

Keep the existing [Launcher and loopback boundary](adr/0001-reuse-teampulse-local-desktop-architecture.md) and [Browser Session checks](adr/0010-reuse-teampulse-browser-session-limits.md). [Ask Cove](chrome-extension.md) provides the model for scoped access. Its extension credentials, trusted origins and loopback addresses stay specific to Chrome on the Mac.

Use a dedicated HTTPS page for the phone and a temporary online mailbox to exchange encrypted WebRTC connection descriptions. After setup, chat travels directly over an ordered, reliable WebRTC data channel. A public service relaying chat would change the privacy promise. Opening the current HTTP port on Wi-Fi would expose the desktop interface and leave the initial page vulnerable to tampering. Browsers give loopback special treatment under [Secure Contexts](https://www.w3.org/TR/secure-contexts/#is-origin-trustworthy).

```mermaid
flowchart LR
  subgraph Mac["Cove for Mac"]
    L["Launcher · QR, approval, disconnect"]
    T["Phone transport · WebRTC"]
    G["Local Service · phone grants"]
    C["Chat · admission, context, generations"]
    P["Persistence · local history"]
    A["App runtime · approved copy and view"]
    V["Visible sandbox on Mac · Reading Inbox"]
    L -->|local control| G
    T <-->|restricted commands and events| G
    G <--> C
    C <--> P
    G <--> A
    A <--> V
  end
  W["HTTPS phone page"] -->|load once| B["Mobile browser"]
  S["Temporary signaling mailbox"] <-.->|encrypted setup| T
  S <-.->|encrypted setup| B
  B <-->|direct Wi-Fi data channel| T
```

| Owner | Responsibility |
| --- | --- |
| SwiftUI Launcher | Own native pairing UI, model choice, approval and the connected indicator. Observe lock, sleep, user switches and Wi-Fi changes. Use the authenticated local control path. |
| Phone transport | Run a narrowly scoped Mac helper for one attempt. Own ICE, DTLS, protocol framing and bounded queues. Use private process IPC. Give it no Launcher control credential, Provider Keys, database access or generic HTTP forwarding. Treat this helper as trusted with chat text. |
| Local Service | Own the invitation deadline and in-memory grant. Bind it to the helper instance, approved channel and selected scopes. Only the Launcher can approve. Recheck access on each command and before emitting content. |
| App runtime | Own installed copy identity, view lifecycle, permission checks and App storage. Deliver only approved results from a visible sandbox on the Mac. |
| Chat and persistence | [Chat](adr/0012-make-chat-the-local-service-application-facade.md) owns admission, context, cancellation and recovery. Persistence alone writes local records. The phone adapter uses a restricted Chat interface. |
| Mobile web client | Render text and fixed controls. Keep credentials, cursors and display state in memory. Exclude HTML, remote images, scripts from model output and automatic link previews. Clear the view on termination. |

### Pairing protocol to validate

1. **Off by default.** Start the helper only after the menu action. Create fresh WebRTC credentials, a random mailbox identifier and a 256-bit invitation secret. Put version, identifier, secret and the Mac's SHA-256 DTLS certificate fingerprint in the HTTPS [URL fragment](https://www.rfc-editor.org/rfc/rfc3986.html#section-3.5). Use a fixed, dedicated origin without redirects. Remove the fragment immediately with `history.replaceState`. Treat screenshots, scanner history and copied links as sensitive until expiry.
2. **Protect setup.** Use a reviewed authenticated-encryption scheme for the offer and answer, with distinct directional keys derived from the invitation, unique nonces and authenticated version, role and attempt ID. Authenticate descriptions before processing candidates. Verify the Mac fingerprint against the QR value. The mailbox never receives the secret. Limit message size, attempts and request rates. Delete both envelopes on completion or after 120 seconds. The Mac enforces its own deadline.
3. **Require a local path.** Start with Wi-Fi and directly attached private IPv4 peers. Use no external STUN or TURN servers. Bind Mac UDP traffic to the chosen interface. Enforce allowed source and destination addresses before ICE probes and on every path change, including resolved mDNS and [peer-reflexive candidates](https://www.rfc-editor.org/rfc/rfc8445.html#section-7.2.5.3.1). Reject loopback, off-link routes, tunnels, relays and uncertain paths. Never trust a client-reported SSID or candidate type. This constrains the Mac's network path and cannot prove physical proximity.
4. **Approve the exact channel.** Atomically reserve the first valid attempt. Remove the QR, reject competing attempts and display a fresh random six-digit comparison code sent over that channel. The code has no login endpoint. Bind the Mac's approval to the pending attempt and both verified DTLS fingerprints. Reject stale approvals. Until then permit only pairing and teardown. On mismatch, rejection or timeout, destroy the attempt and require a fresh QR.
5. **Close setup.** Drop the mailbox and secret. A grant lives only on the approved channel. No cookies, reusable bearer, session transfer, second tab or automatic renegotiation. [Data channel protection](https://www.rfc-editor.org/rfc/rfc8831.html#section-3) relies on [authenticated peer fingerprints](https://www.rfc-editor.org/rfc/rfc8827.html). It does not protect against a compromised endpoint.

The page publisher can change the code that handles chats. Treat it as a trusted software distributor. Use an isolated origin, reviewed versioned builds, restrictive CSP, no embedding, no third-party scripts, analytics, service worker or content storage. Set no-referrer and no-store policies. The page host and mailbox can observe IPs and timing. Keep secrets, SDP, addresses, prompts and responses out of application logs. Disclose these dependencies before opt-in. A fresh pairing requires internet access. An established chat should survive loss of internet while the direct path stays up.

## Mini Apps on the phone

The [Chrome panel](adr/0085-open-mini-apps-in-the-chrome-side-panel.md) already opens an installed copy with a view scoped to its release and permissions. Its assets come from loopback, which the phone cannot use. Start with a narrow phone view of [Reading Inbox highlights](adr/0088-save-browser-highlights-in-reading-inbox.md). Keep App code, SQL and the view credential on the Mac.

| Phone request | Mac enforcement |
| --- | --- |
| Open Mini Apps | Return only the approved copy's label and supported actions with an opaque session handle. Never enumerate the Mac's library. Chat-only pairings get no App operations. |
| Read highlights | A visible Mac App panel invokes the declared `inbox.browserClippings` action in the existing sandbox. Restrict the view to a reviewed release, read-only storage and the approved list operation. Return bounded pages of plain text and display titles. Strip locators, file paths, URLs and other records. |
| Preview in Chat | Require both scopes. Copy one displayed excerpt into an editable phone draft. No automatic context sharing, model call or write. Once sent, the text is retained in Chat independently of the App. |
| Leave the view | Close its credential and discard pending results. Revalidate the copy, release, generation and settings revision before every call and reply. Disable, update, removal or closing the Mac panel invalidates that view. A changed copy needs new approval. |

An Apps-only pairing cannot submit prompts. A phone cannot supply SQL, an arbitrary action name, SDK RPC, a package URL or a desktop copy ID. The Mac must enforce read-only operation even when App code asks to write. A copy that requires a write during startup is ineligible. Test with two copies carrying different records and remove one during a pending read.

For writes, require a separate user grant and an App-owned transaction with an operation UUID and revision check. Retry a lost acknowledgement with the same UUID. Show a conflict on a stale revision. For full panel support, first demonstrate the [existing sandbox guarantees](adr/0074-run-app-owned-mini-app-interfaces.md) on mobile, including opaque origin, CSP response headers, frame identity, pinned assets and bounded SDK calls. Never inject package HTML into the trusted phone page. Keep file, speech, model, outbound network, install and update privileges off by default.

## Chat contract and failure handling

- The versioned protocol separates session disconnect, approved App operations and Chat commands. Chat accepts only `send`, `status`, `events` and `stop`. Resolve the thread and model from the grant. Never accept desktop IDs, URLs, methods or Provider configuration. Cap input at 8 KiB of UTF-8 per turn, one active send and a bounded output buffer. Drop slow subscriptions and resynchronize from Chat. Return safe error codes.
- Create the Conversation lazily on the first accepted send. Retain the ordinary Chat classification under [ADR 0092](adr/0092-identify-browser-conversations-in-history.md). Authorization uses the live grant. Allow only this thread's phone turns, a neutral prompt and one installed managed model. Exclude the workspace System Prompt, Projects, retrieval and desktop context. Enforce the target inside Chat on every new send, following [local model admission](adr/0086-select-the-chrome-chat-model-independently.md). A missing model stops new sends.
- Serialize desktop mutation and phone admission for this thread. Before a desktop edit, move, takeover or deletion, invalidate access, stop dispatch, cancel the phone's running Generation and wait for its terminal state. Apply [existing deletion rules](adr/0006-stop-before-clearing-chat-history.md). A failed cancellation leaves access revoked and the mutation pending or refused. Never cancel another surface's work.
- Give each send a stable [client request ID](adr/0007-make-generation-submission-idempotent.md). Deduplicate within the grant before model admission, including a lost acknowledgement on the first send. Reject reuse with different content. Separate command acknowledgement from sequenced [Generation events](adr/0011-separate-generation-command-and-event-stream.md). After a gap, read authoritative status and saved turns. Never turn a partial display into a saved answer.

| Condition | Proposed behavior |
| --- | --- |
| Permission denied, Wi-Fi isolation or setup outage | Explain the failing step. Offer a fresh attempt on a network that permits peer traffic. Keep desktop chat available. Never suggest disabling a firewall or accepting certificate warnings. |
| Mac busy | Show **Mac is busy** and preserve the draft. No hidden queue, interruption or cloud fallback. |
| Brief interruption | Freeze input for up to 30 seconds. Resume only on the same authenticated channel and path. Query status before retrying. Channel replacement, a discarded tab or timeout requires a new scan. |
| Lock, sleep, network change, quit, helper loss, disconnect or expiry | Revoke first, close streams and sockets, cancel owned work and clear secrets. Require a fresh QR. Expire at 15 minutes without user action or two hours total. Heartbeats never extend access. |
| Mac service restart | Start disabled. Preserve completed history and apply existing interrupted Generation recovery. Never restore access from saved history. |

Revocation blocks further delivery at the Mac. It cannot recall text already delivered to the browser, copied by the user or captured in a screenshot.

## Delivery gates

1. **Prove the transport first.** On physical iPhone Safari and Android Chrome, connect a signed Mac build to an echo-only client. Test permission denial, [browser address privacy](https://www.rfc-editor.org/rfc/rfc8828.html), mDNS, multi-interface Macs, VPNs, guest isolation, background tabs and WAN removal after pairing. Require 19 of 20 successful attempts per supported browser on a reachable home LAN, within ten seconds of Connect excluding user prompts. Verify traffic stays on the chosen interface. If path enforcement or compatibility fails, pause release and revisit transport.
2. **Prove access control with synthetic data.** Test concurrent scans, copied and expired invitations, altered signaling, mismatched digits, stale approvals, cross-thread reads, lock during streaming, service loss, oversized frames and cancellation races. Test Apps alone without any model, Chat alone and both together. Reject writes and access to sibling copies. Verify no content before approval or after revocation, zero duplicate Generations after replay, and no effect on desktop or Chrome access.
3. **Ship behind explicit opt-in.** Review the protocol and helper isolation, record an ADR, update privacy and configuration docs, and test rollback with the feature disabled. Run `make check`, Go race tests, Swift tests, browser flows and signed macOS packaging. Verify no phone sockets or pairing requests at startup. No runtime or privacy policy changes are part of this proposal.
