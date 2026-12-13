# User-directed browser reading and voice tools

Extend ADRs 0055, 0078, 0080, 0085, 0086 and 0088 for Ask Cove 0.4.0.
The paired browser may create additional local conversations during its grant.
Only IDs created under that grant can change the scope of turn routes. Scope
expires with the pairing. Chat continues to own on-device generation, including
PNG attachments. A page cannot submit a model request by sending DOM events.

Bounded PDF pages and PNG recognition use a bundled PDFKit and Vision helper,
with input and output on private pipes. Audio uses managed speech and installed
transcription models. Recording starts only on a user's action. No cloud fallback.

Extend the session-only capture rule in ADR 0088 for explicit saves. Pending
saves use a trusted-context local outbox until acknowledged by the chosen App
copy. Article snapshots are text chunks in Reading Inbox. A cover is stored as
a link and never fetched automatically. Site access for inline controls and
scroll progress is optional. An opt-in 12-hour connection survives a browser or service restart on
the same port. Chrome's trusted extension storage keeps the credential only
when requested. The service stores its SHA-256 verifier, expiry and scoped
conversation IDs in a private file. On reconnect, a fresh nonce and HMAC
verify the endpoint before Chrome presents a remembered credential. The
original expiry does not advance. Revoke and replacement discard the grant.
Session-only pairing remains the default. App view tokens are never restored.

Translation, writing help, tag suggestions and intermediate summary steps
use an isolated local completion. Chat enforces the managed chat model,
shared admission, request cancellation and bounded output. These steps
consume no conversation IDs and carry no prior messages. Only explicit
chats and the final page summary use durable turns. Page summaries exclude
unrelated draft attachments.
