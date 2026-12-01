# Version App author kits and initialize SDK context

Date: 2026-12-01

This extends ADRs 0074 and 0076 without adding network access, background
execution, automatic model tools or a second application runtime.

The host supplies its own SDK. Ordinary Apps do not negotiate a separate wire
protocol. A small SDK-ready notification receives the initial surface, dimensions,
method availability and theme before the document finishes loading. Initialization
is bounded and can be retried on reopen. The host observes its actual data-theme
attribute. App initialization and migrations still belong to the App; SDK readiness
does not mean business initialization succeeded.

The SDK exposes host release metadata, an SDK API version, readiness and method
availability for the current surface. Availability is independent of permission
and model selection. Existing host admission remains authoritative. Startup and
uncaught-error notices carry categories rather than arbitrary App error text,
stack traces, prompts or records. These notices do not promise process isolation
or reliable detection of arbitrary JavaScript loops.

An optional minimum host version is checked before strict manifest validation.
Already released parsers cannot learn this new field; compatible downloads and
version-matched guides remain necessary. Development builds may retain existing
release metadata, so feature checks and kit snapshot identity distinguish their
capabilities; a release version alone is not proof of preview support.

The author kit is exported by Cove with a source revision and file digests.
Stable kits come from the exact release tag, while workspace kits are explicitly
preview snapshots. CoveWeb consumes these artifacts, retains immutable versioned
copies and checks its stable alias against its published host download. Stable
and preview packages, prompts and starter files are separate. Updating the
website's stable contract follows publication and verification of the host.
Stable source references resolve only in the tag namespace, including annotated
tags. Exports require an empty output directory so omitted files cannot leak
from an earlier snapshot into a release archive.

Known Finder metadata is excluded consistently from directory import, archive
import and packing, including signature resource sets. Unsafe paths, duplicate
entries, symlinks, archive limits and signature verification remain enforced.
Application resource count is checked after filtering, with independent bounds on
all archive entries and all expanded bytes, including ignored metadata.

Resource-load errors are captured before they bubble, so a missing App script
can be reported after the SDK is ready. Only a fixed error category reaches the
host; resource URLs and exception text are excluded.

CoveWeb generates the public first-App prompts from its template and the selected
kit identity. Publication checks include those generated prompts, and the build
page reads its host version from the same kit. Promoting a host cannot leave an
older prompt silently paired with newer guides.
