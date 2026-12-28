# Version the shared phone runtime

This replaces the checkout-based asset sync in
[ADR 0096](0096-host-phone-pairing-on-the-mac.md) and extends
[reviewed export](0113-store-photos-in-installed-copies.md).

## Decision

CoveWeb owns one browser-ready source for Standard and Local HTTPS.
Its standalone `cove.phone-runtime/1` bundle contains seven static files
and a private build manifest. The version is the SHA-256 digest of the
format, both document policies and the ordered file digests. Updating any
of them produces a new version. The website serves the verified files in
place. The Mac imports the same bytes, generates its policy constants and
checks the pinned result offline. Neither host serves the manifest or loads
code from the other repository at runtime.

Review the source and the exact version before promotion. A digest detects
drift but cannot identify the publisher. Both builds reject local edits
that no longer match the reviewed manifest. Compare the Mac pin against
the website artifact before shipping a shared update. See the
[promotion steps](../development.md#phone-runtime).

## Compatibility

A new website and an older installed Mac can coexist. Each surface reports
the bare MIME types accepted by its own export validator through
`mediaExportFormats`. On a phone the current copy must also have its Mac
export grant. The SDK treats absent format information as unknown and
keeps existing export calls compatible. A format check makes no RPC.
It cannot authorize a save, replace foreground review or establish
browser recording support. Pairing, signaling, grants and the sandbox
remain unchanged.
