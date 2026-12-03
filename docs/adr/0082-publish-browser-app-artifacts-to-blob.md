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
and the release index in Git. New generated `.coveapp` packages and storefront
cover and screenshot files are published to public, CoveWeb-associated object
storage instead of being committed to either Git repository. `apps:build`
computes the release catalog before upload. New entries retain the stable
website `download_url` and add an immutable `package_url` for the Blob object.
Release metadata records each object's immutable pathname, full SHA-256 digest
and byte size. Media metadata also records dimensions and accessible text. App
runtime resources remain inside the self-contained `.coveapp` package. Any runtime
resource obtained outside Git during a build must be pinned by digest and
verified before packing.

Building and publishing are separate operations. An offline build validates the
source and package with the author CLI for the intended Cove host and exercises
fresh installs and relevant upgrades. A protected publication job uploads only
new, content-addressed objects without overwriting existing paths. It verifies
the uploaded bytes against the release metadata before making a release
eligible for website synchronization. Published objects stay available for old
deployments, download links and rollbacks. Incomplete uploads do not advance
the CoveWeb snapshot; unreferenced staging objects may be collected only after
a retention period and a reference check. Public object URLs are accessible to
anyone who knows them, including before a website change makes a release
discoverable.

CoveWeb's `apps:sync` consumes an exact `cove-apps` publication snapshot and
commits only the verified catalog and media metadata. The site does not copy
package or image bytes into `public/apps/`, query the source repository at
runtime, or enumerate object storage to discover releases. Its existing
`/apps/<publisher>/<app>/<version>.coveapp` links remain stable: an allowlisted
website download route resolves each indexed identity to its immutable object
URL. Existing static packages continue to serve their historical paths during
migration. An automated synchronization may propose a CoveWeb change, but the
reviewed website snapshot and deployment remain the point at which a release
becomes publicly discoverable.

Publication checks the package's identity, digest, size, host compatibility
and signature where applicable, and checks image type, dimensions, digest and
references. CoveWeb checks snapshot structure and immutable mappings before
building; it need not download every historical package on every build.
Independent periodic audits can recheck published objects. Neither an object
URL nor a checksum authenticates a publisher; signed App update rules remain
those of ADR 0075. The Cove Local Service continues to import a downloaded
file only after the user's local review. This decision adds no remote install,
automatic update or `cove://install` contract.

## Consequences

The publication metadata and object bytes form one immutable release record.
Changing a package requires a new App version; changing a media file requires
a new content-addressed object and a reviewed metadata update. If upload or
verification fails, CoveWeb keeps its prior snapshot. Rolling back the site
restores a prior metadata snapshot while its referenced objects remain
available. Storage credentials belong only to the protected publication job,
not App source, packages, website pages or untrusted pull-request jobs.

The historical packages already committed in `cove-apps/releases/` and copied
to CoveWeb remain valid during migration. New releases use object storage and
the stable website download route. The former requirement in ADR 0081 to keep
new package bytes in `cove-apps/releases/` and copy them to
`coveweb/public/apps/` is superseded.
