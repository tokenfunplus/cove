# Check browser App updates from My apps

Date: 2026-12-12

## Context

[ADR 0081](0081-centralize-browser-app-releases-in-cove-apps.md) and
[ADR 0082](0082-publish-browser-app-artifacts-to-blob.md) make a reviewed
CoveWeb deployment the point of public discovery. This decision extends
discovery to version notifications inside the local library. Package
distribution, authentication and the signer rules in
[ADR 0075](0075-pin-browser-app-update-signers.md) remain unchanged.

## Decision

CoveWeb serves a public, versioned snapshot at
`https://www.hicove.io/apps/updates.json`. Format 1 lists stable releases
with publisher, app, version, minimum host version, features and requested
capabilities. It includes earlier versions so older clients can compare
features and select a compatible release. The snapshot carries no package
URLs, signing decisions or install instructions.

With installed Apps present, My apps asks the Local Service to check when
opened and hourly while active. Users can disable automatic checks in
**Updates** or check manually. The service requests the same fixed HTTPS
URL for every library, without cookies, session headers, app IDs or a
request body. It rejects redirects, limits the response to 2 MiB and uses
an eight-second timeout. A successful snapshot is reused for one minute.
Library browsing and local operations work if the check fails.

The runtime compares publisher and App labels and numeric versions locally.
Matches are advisory. A listing cannot authenticate an installed package.
Opening a release page is an explicit user action. Users download the file
through the website and import it using the existing local review, backup,
permissions and signing-key checks. This decision adds no automatic package
download or installation.

## Consequences

Groups, order, recent items, pins and automatic-check preferences are local
to the browser profile and origin. The local host can also show activity
across tabs and Mac windows. Only live host frames report a short-lived
lease for the current generation. Closing a frame releases its lease and
unexpected exits expire after 75 seconds. Read-only inline snapshots do
not report activity. Status polling returns counts and flags, with no task
prompts or results. Chat retains ownership of all generation and settlement.

Storage usage counts database files and journals, recovery files and the
current package on demand. A package can be shared by multiple installations.
Summing those figures across the library could count shared files twice.
