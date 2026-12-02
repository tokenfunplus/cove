# Centralize browser App releases in cove-apps

Date: 2026-12-02

This decision transfers canonical first-party browser App source and publication
data from CoveWeb to `cove-apps`. It supersedes the source and release ownership
assigned to CoveWeb in the **Independent application sources and releases** and
**Public discovery and local installation** sections of [ADR 0073](0073-host-declarative-mini-apps-on-the-mac.md).
ADR 0073's data-only package and signed-index design was already replaced as a
runtime by [ADR 0074](0074-run-app-owned-mini-app-interfaces.md). This decision
does not restore that runtime. It preserves the local installation and signer
boundaries in [ADR 0075](0075-pin-browser-app-update-signers.md) and the versioned
author-kit boundary in [ADR 0077](0077-version-app-author-kits-and-initialize-sdk-context.md).

## Decision

`cove-apps` is the single publication source for first-party browser App source,
build recipes, scenario and upgrade checks, public details, immutable package
bytes and the release index. The index is
`cove-apps/catalog/browser-app-index.json` with
`format: "cove.browser-app/1"`; packages are stored under
`cove-apps/releases/<publisher>/<app>/<version>.coveapp`. Each release identity
maps to one exact package. Source and dependencies stay outside the clean runtime
directory passed to `coveapp validate` and `coveapp pack` or `coveapp sign`.
Publication validates the package using the author CLI for its intended Cove
host, exercises fresh installs and relevant upgrades, and checks its digest,
identity and minimum-host compatibility. The four migrated 2.0.0 and 2.1.0
archives are unsigned. Cove Beta 16 lists 2.1.0 as stable and retains the
2.0.0 downloads for Beta 15. For a future signed version, publication
also verifies its signature with a host that supports App signature verification.
Signing keys remain outside source control and packaged resources. A signed
installed copy retains its publisher key across updates; changing that key
needs a separate host contract. An existing version cannot gain a signature
without changing its immutable bytes.

The `cove-apps` source, index and archive checks establish byte consistency.
They do not replace the target host's package parser. Publication requires
validation of committed source directories and archives with the matching Cove
CLI, in addition to repository CI checks; a newly built package passing the
author CLI does not establish that later committed bytes remain valid.

CoveWeb retains the public `/apps` listing, details and download URLs. Its
`apps:sync` step consumes a selected `cove-apps` snapshot, copies the index to
`lib/browser-app-catalog-data.json` and the exact package bytes into
`public/apps/`, and commits this verified website snapshot before building pages
from that data. A failed or inconsistent sync blocks publication. CoveWeb does not maintain another canonical App source, edit
package bytes, or sign releases. It continues to consume versioned Cove author
kits and own the public authoring experience under ADR 0077. App publication
does not require rebuilding Cove itself.

The Cove Local Service continues to import and review local browser App folders
or ZIP-based `.coveapp` files. Persistence owns installed releases, copies, data
and backups; Chat owns model work. Public browsing exposes no local inventory or
user data. The browser App runtime has no remote catalog install, update or
`cove://install` contract in this decision. A future direct-install flow must
define its own authenticated download, package verification, review and update
rules before using a deep link.

The old signed format-2 declarative catalog, its signing authority and its
`/api/mini-apps/catalog` endpoints are not reused for browser Apps. Historical
declarative package identities and installed data remain unchanged. Stable,
previous, and preview browser App releases remain separate and are checked against their
matching host and author-kit versions. The migration moves the existing
published browser App source and releases, including prior stable and preview variants,
plus unpublished development examples such as Pocket Tarot. Old declarative DSL
fixtures may remain in CoveWeb's test area until their own cleanup; they are not
publication inputs.

## Consequences

Moving App source or a release between repositories must preserve the exact
published package bytes, version identity and download URL. CoveWeb's build must
fail on a missing release, digest mismatch, conflicting version or stale index
instead of silently serving a different package. A release can be prepared and
reviewed in `cove-apps` independently of a CoveWeb layout change, while the
website deployment remains the point at which that release becomes publicly
discoverable.
