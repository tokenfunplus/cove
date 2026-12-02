# Distributing Browser Apps

`cove-apps` is the publication source for first-party browser Apps. It owns each
App's source, build and scenario checks, public details, immutable `.coveapp`
releases, and the release index at `catalog/browser-app-index.json`. Published
packages live at `releases/<publisher>/<app>/<version>.coveapp`. The index uses
`format: "cove.browser-app/1"`; it describes browser App releases and is not the
retired declarative Mini App catalog.

CoveWeb owns the public presentation at `https://www.hicove.io/apps`. Its
`apps:sync` step consumes a `cove-apps` snapshot, copies the index to
`lib/browser-app-catalog-data.json`, and copies the exact package bytes under
`public/apps/`. CoveWeb renders listings, details and version downloads from that
snapshot while preserving the existing public download URLs. It does not edit,
repack or sign App releases. The website still owns its public authoring page and
consumes versioned Cove author kits as described in [ADR 0077](adr/0077-version-app-author-kits-and-initialize-sdk-context.md).

Local Cove owns **My apps**, file and folder import, installation review,
permissions, installed-copy data, backups and the App workspace. Users download
a `.coveapp` from CoveWeb and import it locally. Installed copies remain usable
offline, and CoveWeb does not receive their inventory or data. The current browser
App runtime has no remote catalog installation or automatic update protocol;
the old `cove://install` and `/api/mini-apps/catalog` paths belong to the retired
declarative runtime. A future browser App deep link or update protocol needs its
own host contract and review boundary.

## Publishing a release

1. Change the App in `cove-apps`, including its tests and public details. Build a
   clean runtime directory separate from source and dependencies. The `coveapp`
   packer treats every file in that directory as an App resource, and enforces
   resource types, path safety, file-count and size limits.
2. Use the author CLI for the intended Cove release to validate and package the
   runtime directory. Run fresh-install and data-preserving upgrade checks for
   the affected App. A signed release requires a target host that verifies App
   signatures. Keep its Ed25519 private key outside all repositories and the
   App source directory.
3. Publish one immutable package per `publisher`, `app` and `version`, then add
   its metadata and exact package reference to the `cove-apps` index. Never
   replace the bytes of an existing version. A signed installed copy accepts
   updates only from the same signing key; key rotation needs a separate host
   contract. Check the package identity and digest, and verify its signature
   when present, with the matching Cove author CLI. The four migrated 2.0.0
   and 2.1.0 archives are unsigned. Cove Beta 16 lists 2.1.0 as stable and
   retains the 2.0.0 downloads for Beta 15. Adding a signature to one of
   those versions would change its published bytes; use a new version instead.
4. Run CoveWeb's sync and build checks against a selected `cove-apps` snapshot,
   then commit the verified website snapshot with the site change.
   Confirm the copied package bytes match their indexed digests and the public
   pages link to the intended versions. The repository's index and archive checks
   establish byte consistency; a separate validation with the matching Cove CLI
   establishes that the host parser accepts each package. Both are release gates.
   Publish the site only after these checks pass.

Keep stable, previous, and preview releases distinct. A manifest's optional
`min_host_version` is checked by newer hosts, but already released parsers cannot
recognize fields added later. Test each public package with its targeted Cove
host and author kit; a newer development build passing validation does not prove
compatibility with an older published build.

## Retired declarative catalog

The signed format-2 index built by `scripts/build-mini-app-catalog.mjs`, its
`COVE_APP_CATALOG_*` settings and `/api/mini-apps/catalog` endpoints describe the
earlier data-only Mini App runtime. The normal service retires those endpoints
when browser Apps are enabled. Do not feed `browser-app-index.json` to that
client or treat its Ed25519 catalog key as a browser App signing key. Historical
declarative release identities remain for compatibility with existing local
data. See [ADR 0073](adr/0073-host-declarative-mini-apps-on-the-mac.md),
[ADR 0074](adr/0074-run-app-owned-mini-app-interfaces.md), and
[ADR 0081](adr/0081-centralize-browser-app-releases-in-cove-apps.md).
