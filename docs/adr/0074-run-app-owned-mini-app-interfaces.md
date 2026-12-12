# Run App-owned Mini App interfaces

Date: 2026-11-29

Mini Apps carry HTML, CSS, JavaScript and packaged resources, rendered in an
opaque-origin sandbox. Application code owns layout, state and business rules.
Cove owns instance identity, permissions, SQLite access and model lifecycles.
This replaces the declarative UI/operation direction in
[ADR 0073](0073-host-declarative-mini-apps-on-the-mac.md).

The normal Local Service now initializes the browser runtime and its installed
App surface. The separate developer preview uses temporary data and the same
package/SQL/SDK implementation. Core Chat schema migrations remain unchanged.
The old declarative API is retired in the normal service; its source fixtures
and tests remain for a separate removal pass. This is not a parallel product
runtime.
See the [implementation plan](../mini-app-runtime-refactor-plan.md).

## Execution and trust

Use both iframe sandbox attributes and a CSP sandbox response header, including
when App URLs open directly. App code receives no Cove session credentials or
Provider Keys. A trusted shell checks the sending frame and binds the instance;
Go validates the capability and arguments. Package resources use private,
release-scoped paths with narrowly scoped CORS. External requests and resources
are blocked where browser controls permit. WebRTC and browser availability
remain known limits; imported code is explicitly trusted, not malware-isolated.

The initial runtime has no server-side JavaScript, hidden command executor,
background scheduling or App network grant. Manual Chat actions execute
in a visible App frame. Flat action inputs and fixed text/item-list results
keep host rendering bounded. Result attachment and App SDK attachment share the
same opener-bound draft destination.

## Storage and models

Each instance has an independent SQLite file. A separate App driver and pinned
connections apply limits without changing the core driver. Atomic migration
batches read and advance user_version inside BEGIN IMMEDIATE. Applied SQL and
normalized parameters are checked against host-reserved migration digests in the
same transaction. The reserved table travels in SQLite snapshots, avoiding a
separate sidecar commit/recovery protocol. App SQL cannot address `_cove_` names;
this remains a trusted-code guardrail rather than an authorizer. Untracked
experimental databases fail startup without being erased. A host generation
invalidates stale pages on import, restore and update. Ordinary writes are not
automatically retried. Conservative SQL validation is a trusted-code guardrail,
not an authorizer-based SQL sandbox.

Persistence owns consistent backups and instance data. Updates take a backup;
normal downgrades are rejected. A pending upgrade does not replace the last
recovery pair until its startup migration succeeds, including across restarts.
Explicit recovery pairs old code with matching old data. Model tasks use Chat's
existing lifecycle, admission and frozen target policy, with credentials outside the frame and retained completion results.

## P0 evidence and cutover

The Spike must demonstrate the full Tarot interaction, persistence, migration,
backup/restore and an AI request, plus the five baseline checks in the plan.
Simulation must be labelled and cannot stand in for real-model acceptance.
The public author kit and normal installation workflow are checked with an
independent author App and a retained-data update. Official browser App publication
and removal of legacy fixture source remain separate cleanup/distribution work. Native selection,
file picking, Quick Panel actions, model-proposed actions and speech are deferred
for this iteration as confirmed in the plan.

Host forwarding validates an exact operation-specific parameter allowlist before
privileged HTTP dispatch, including primitive operation names; App fields cannot
replace host generations, operations or approval metadata. Host task outcomes
retain the last 30 terminal results per copy for at most seven days, preserve
running/pending settlements, and are removed when that copy is deleted.


## Interrupted local operations

Mini App store initialization is optional for ordinary Chat startup. A failed
App registry, database recovery or task journal initialization disables the
browser App API with an authenticated unavailable response, preserving its files
and leaving Chat on the core store. It never re-enables the retired runtime.
Correcting the App storage problem and restarting Cove retries initialization;
there is no automatic data reset or in-process recovery coordinator.

Before replacing an installed database for recovery or import, persistence saves
an intent with the original copy metadata and a SQLite rollback snapshot. The
restore or recovery request must still match the app release and database
generation the user reviewed. The final registry rename switches the metadata
and clears the intent together.
Startup rolls back an incomplete replacement before admitting App operations.
Version 1 deliberately fences an interrupted copy until restart rather than
adding an in-process rollback/retry coordinator. Unaffected copies remain usable.
Successful version recovery removes its consumed upgrade backup; installed-copy
database exports remove their temporary on-disk snapshot after reading the bytes.
Deletion records a tombstone before file cleanup and retries cleanup on restart
or repeated deletion. Host task history is removed only after copy removal.

Accepted runtime model outcomes are staged to a private host-owned settlement
journal before the final task-database write. Startup replays the frozen result
and exact verification receipt without inference. Browser tasks without a saved
outcome remain visible and protected from retention until explicitly discarded;
startup does not silently convert them into failed/expired results. If both local
journal and database writes fail, the UI still labels that result memory-only.
These guarantees concern process interruption and do not promise recovery from
arbitrary filesystem corruption or loss of the storage device.
