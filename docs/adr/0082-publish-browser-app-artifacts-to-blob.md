# Publish browser App artifacts to object storage

Date: 2026-12-03

This decision changes the storage and website snapshot clauses of
[ADR 0081](0081-centralize-browser-app-releases-in-cove-apps.md). It keeps
`cove-apps` as the first-party publication authority, and preserves the
package, compatibility, signer, local-import and author-kit boundaries in
[ADRs 0074](0074-run-app-owned-mini-app-interfaces.md),
[0075](0075-pin-browser-app-update-signers.md), and
[0077](0077-version-app-author-kits-and-initialize-sdk-context.md).

## Decision

`cove-apps` retains App source, build recipes, tests, release and media metadata,
and the release index in Git. New generated `.coveapp` packages are published
to a private Blob store; storefront covers and screenshots are published to a
separate public Blob store. These generated files are not committed to either
Git repository. `apps:build` computes the release catalog before upload. New
entries retain the stable website `download_url` and add an immutable, relative
`package_blob_path` with the full digest as a directory and the version as the
download filename. Release metadata records each object's immutable pathname,
full SHA-256 digest and byte size. Media metadata also records dimensions and
accessible text. App runtime resources remain inside the self-contained
`.coveapp` package. Any runtime resource obtained outside Git during a build
must be pinned by digest and verified before packing.

Building and publishing are separate operations. An offline build validates the
source and package with the author CLI for the intended Cove host and exercises
fresh installs and relevant upgrades. A protected publication job uploads only
new, content-addressed objects without overwriting existing paths. A signing
key holder uploads a new signed package to the private store before the source
PR is merged. The protected job verifies its exact bytes, source resources and
signature with the pinned Cove CLI, without receiving the signing key. On each
main-branch publication it reconciles the catalog with private storage, so a
later push can complete an unsigned package upload left by an earlier push.
A missing signed package requires a key holder to repair it and cannot advance
the website snapshot. Published objects stay available for old
deployments, download links and rollbacks. Incomplete uploads do not advance
the CoveWeb snapshot; unreferenced staging objects may be collected only after
a retention period and a reference check. Public storefront image URLs are
accessible to anyone who knows them. Package objects require private-store
authentication even when their path is known.

CoveWeb's `apps:sync` consumes an exact `cove-apps` publication snapshot and
commits only the verified catalog and media metadata. The site does not copy
new package or image bytes into Git, query the source repository at runtime,
or enumerate object storage to discover releases. Its existing
`/apps/<publisher>/<app>/<version>.coveapp` links remain stable. The download
route requires a Clerk session and, for a new Blob-backed release, issues a
short-lived signed GET URL scoped to that package path. Existing packages
continue to stream from `app-packages/` through the same authenticated route
during migration. An automated synchronization may propose a CoveWeb change,
and records the exact source commit so an older publication job cannot replace
a newer website snapshot. The reviewed website snapshot and deployment remain
the point at which a release becomes publicly discoverable.

Publication checks the package's identity, digest, size, host compatibility
and signature where applicable, and checks image decoding, dimensions, digest and
references. CoveWeb checks snapshot structure and immutable mappings before
building; it need not download every historical package on every build.
Independent periodic audits can recheck published objects. Neither an object
URL nor a checksum authenticates a publisher; signed App update rules remain
those of ADR 0075. The Cove Local Service continues to import a downloaded
file only after the user's local review. This decision adds no remote install,
automatic update or `cove://install` contract.

## Rollout order

Merge CoveWeb's catalog sync workflow and authenticated Blob download route to
its default branch before enabling the `cove-apps` publication workflow or
publishing a new Blob-backed App release. Configure the release bot in both
repositories and private package-store credentials for the protected `cove-apps`
publication job, trusted key-holding publisher, protected CoveWeb sync workflow
and authenticated CoveWeb server download route before that first publication.
GitHub delivers a repository dispatch only to a workflow already present on
the destination's default branch.

After the CoveWeb changes are live, enable the `cove-apps` publication workflow.
For a signed release, a trusted key holder uploads the signed package before
merging its source PR; the protected job then verifies it and dispatches the
exact published source commit to CoveWeb. Review and merge the generated website
snapshot PR, then verify the deployed listing and authenticated download. If
`cove-apps` publication was enabled first, run CoveWeb's sync workflow manually
with that published source commit as `source_sha` after the website workflow is
on its default branch.

## Consequences

The publication metadata and object bytes form one immutable release record.
Changing a package requires a new App version; changing a media file requires
a new content-addressed object and a reviewed metadata update. If upload or
verification fails, CoveWeb keeps its prior snapshot. Rolling back the site
restores a prior metadata snapshot while its referenced objects remain
available. Package-store credentials belong only to the protected `cove-apps`
publication job, trusted key-holding publisher, protected CoveWeb sync workflow
and authenticated CoveWeb server download route. Media-store write credentials
belong only to trusted upload jobs. No storage credential belongs in App source,
packages, client pages or untrusted pull-request jobs.

The historical packages already committed in `cove-apps/releases/` and copied
to CoveWeb's private `app-packages/` directory remain valid during migration.
New releases use object storage and the same authenticated website download
route. The former requirement in ADR 0081 to keep new package bytes in
`cove-apps/releases/` and copy them into CoveWeb is superseded.
