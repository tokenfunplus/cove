# Distributing Browser Apps

`cove-apps` is the publication source for first-party browser Apps. It owns each
App's source, build and scenario checks, public details, release and media
metadata, and the release index at `catalog/browser-app-index.json`. New
`.coveapp` packages live at immutable, content-hashed paths in a private Blob
store associated with CoveWeb. Covers and screenshots use a separate public
Blob store. Git records each new object's path, SHA-256 digest and byte size,
plus image dimensions and accessible descriptions. Migrated media retain their
existing paths without full digests. Existing packages in `releases/` remain
available during migration. New catalog entries keep the
website `download_url` and add an immutable relative `package_blob_path`.
The index uses `format: "cove.browser-app/1"`; it describes browser App
releases and is not the retired declarative Mini App catalog.

CoveWeb owns the public presentation at `https://www.hicove.io/apps`. Its
`apps:sync` step consumes an exact `cove-apps` snapshot and commits only the
verified catalog and media metadata. CoveWeb renders listings, details and
version downloads from this snapshot, without reading the source repository or
enumerating object storage at request time. Existing
`/apps/<publisher>/<app>/<version>.coveapp` URLs remain stable. The website
checks the user's Clerk session before serving a download. For a new
Blob-backed release, the authenticated route issues a short-lived signed GET
URL scoped to that package path. Legacy packages still stream through the
authenticated route during migration. CoveWeb does not edit, repack or sign
App releases. It still owns its public authoring page and consumes versioned
Cove author kits as described in
[ADR 0077](adr/0077-version-app-author-kits-and-initialize-sdk-context.md).

Local Cove owns **My apps**, file and folder import, installation review,
permissions, installed-copy data, backups and the App workspace. Users download
a `.coveapp` from CoveWeb and import it locally. Installed copies remain usable
offline, and CoveWeb does not receive their inventory or data. My apps compares
versions locally using the public stable metadata feed described in
[ADR 0089](adr/0089-check-browser-app-updates-from-my-apps.md). Checks are
advisory. Downloads and installation still require user action. The old
`cove://install` and `/api/mini-apps/catalog` paths belong to the retired
declarative runtime.

## Publishing a release

1. Change the App in `cove-apps`, including its tests and public details. Build a
   clean runtime directory separate from source and dependencies. The `coveapp`
   packer treats every file in that directory as an App resource, and enforces
   resource types, path safety, file-count and size limits. Add cover and
   version-specific screenshot metadata, including useful alternative text and
   captions. Marketing images are not App runtime resources.
2. Use the author CLI for the intended Cove release to validate and package the
   runtime directory. Run fresh-install and data-preserving upgrade checks for
   the affected App. A signed release requires a target host that verifies App
   signatures. Keep its Ed25519 private key outside all repositories and the
   App source directory. Keep the build operation offline and independent of
   publication credentials.
3. `apps:build` computes the catalog entry and expected digests before upload.
   After review and successful validation, publish one immutable package per
   `publisher`, `app` and `version` to the private package store. Approved WebP
   images go to the public media store. Trusted upload jobs use content-hashed
   paths without overwriting an existing object, then verify each object
   against its recorded digest and size. Failed or partial uploads do not
   advance the CoveWeb snapshot.
   Never replace the bytes of an existing version. A signed installed copy
   accepts updates only from the same signing key; key rotation needs a
   separate host contract. Check package identity and signature, when present,
   with the matching Cove author CLI. The four migrated 2.0.0 and 2.1.0
   archives are unsigned. Cove Beta 16 lists 2.1.0 as stable and retains the
   2.0.0 downloads for Beta 15. Adding a signature to one of those versions
   would change its published bytes; use a new version instead.
4. After `cove-apps/main` passes CI and publishes new objects, its job triggers
   CoveWeb to sync and verify that published source commit and open a website
   pull request. Review and merge that metadata snapshot after its checks pass.
   CoveWeb records the source commit and refuses to replace a newer snapshot
   with an older delayed publication job.
   Confirm the preview shows the intended version, image order and download
   link. The publish job validates new object bytes; website builds validate
   the snapshot without re-downloading every historical package. Revert the
   website snapshot to roll back discovery while retaining the objects needed
   by old deployments and links.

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
[ADR 0074](adr/0074-run-app-owned-mini-app-interfaces.md),
[ADR 0081](adr/0081-centralize-browser-app-releases-in-cove-apps.md), and
[ADR 0082](adr/0082-publish-browser-app-artifacts-to-blob.md).
