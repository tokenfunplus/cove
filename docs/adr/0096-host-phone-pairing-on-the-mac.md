# Offer local HTTPS pairing alongside the hosted site

Date: 2026-12-15

## Decision

Extend [phone pairing](0095-scope-phone-access-to-one-channel.md) with a local mode. Opening the panel does no network work. The user chooses **Standard** or **Local HTTPS** and explicitly requests the code. Standard uses the configured pairing site with the existing default of `https://www.hicove.io`. An omitted mode keeps that behavior for older Launchers. Local HTTPS never falls back to the hosted site.

The authenticated Launcher control path prepares the public certificate for the current private Wi-Fi IPv4 address. Preparation creates no invitation or listening socket. The Mac shows a SHA-256 fingerprint and exports only the DER issuer certificate. The user transfers it through a trusted channel and manages trust on the phone. No HTTP certificate bootstrap, shell setup, external TLS utility or automatic system trust change is involved.

## Keys and lifecycle

Use a dedicated, nonsynchronizing, device-only login Keychain entry separate from Provider Keys. Generate one P-256 issuer and one TLS leaf for the chosen address. Restrict the issuer to the single IP and TLS server usage, set a zero path length and discard the issuer signing key after one signature. Store only the public certificates and leaf key. No plaintext storage fallback exists. Renew the pair on an IP change, an invalid record or within seven days of the 180-day expiry. A replacement requires a new phone trust decision. See [Apple's TLS requirements](https://support.apple.com/en-us/103769).

The Local Service holds a prepared identity for up to 15 minutes. Start must match its fingerprint, interface and current address. The helper receives the TLS leaf and key over private stdin, never in the URL or process arguments. Only this helper owns the HTTPS socket. Its lifetime follows the existing Launcher lease and session limits. Stop the attempt on address change. The phone must remove obsolete trust profiles separately.

## Transport and boundaries

The helper binds TCP and WebRTC UDP to the selected private Wi-Fi address and interface. The TCP port is chosen by the OS. Reject off-subnet peers before TLS, require TLS 1.3, bound connections and requests, and check the Host and signaling Origin. Serve only the seven bundled phone resources, `/phone/read` and `/phone/answer`. The single local mailbox accepts one answer. Offer publication and retrieval by the Mac happen in memory. No LAN endpoint can start a pairing, publish an offer, request approved content, or invoke the desktop API.

The phone still checks the encrypted offer and pinned peer fingerprint and the Mac still requires a six-digit comparison and explicit grants. Local HTTPS changes only client delivery and signaling. All desktop HTTP routes remain on loopback.

The embedded phone client is a reviewed snapshot of Cove Web. Run `node services/local-service/internal/phoneweb/sync.mjs --check` with a matching sibling checkout to detect drift. Run the script without the flag to refresh the assets and per-document policies together. Mac builds use the checked-in snapshot and work without that checkout. Website updates do not patch shipped local clients. Ship a new Mac build to update the offline surface.
