# Mini App runtime refactor plan

Status: Browser author/install workflow shipped in beta.15; forward-compatible iteration and release cleanup remain

Date: 2026-11-29

Updated: 2026-12-02

## Published baseline and compatibility

Cove 0.1.0-beta.15 has shipped the browser App runtime, core database schema 32,
the `cove.browser-app/1` package format, SDK, App migration checksums in
`_cove_migrations`, and the on-disk `registry.json`. These are now compatibility
contracts. Preserve existing App data, installed copies and append-only
migration steps. Do not rewrite the published 29-to-32 migrations, reset a
database or lower its schema version. Removing legacy tables requires a tested
forward migration. Beta.16 uses schema 33 for image-only Chat turns.

The phases below record the original refactor; current runtime decisions are
[ADR 0074](adr/0074-run-app-owned-mini-app-interfaces.md),
[ADR 0075](adr/0075-pin-browser-app-update-signers.md),
[ADR 0076](adr/0076-open-app-workspaces-beside-chat.md),
[ADR 0077](adr/0077-version-app-author-kits-and-initialize-sdk-context.md), and
[ADR 0079](adr/0079-add-user-mediated-app-host-tools.md). Add compatible SDK and
manifest capabilities where possible; explicitly version and document any
breaking change. Existing packages must continue to work in newer hosts.
Packages using new manifest fields may require a newer host, so CoveWeb must
identify the required build rather than promise beta.15 compatibility.

Package signature verification and signer pinning start with beta.16. The
beta.15 installer does not verify package signatures; adding `signature.json`
does not make new manifest fields compatible with it. Current official
CoveWeb packages remain unsigned. Before advertising signed official updates,
use a retained official signing key and publish its fingerprint; publisher
labels or an arbitrary valid first signature do not establish official identity.

## 1. What v1 delivers

The primary delivery is the author workflow: CoveWeb Copy prompt -> an Agent
reads the matching public guide -> the user describes their own App -> the
Agent creates, previews and repairs a package -> the user imports and uses it in
a supported Cove build -> a later revision preserves their data. The author
needs only the public prompt, SDK contract and tools, not Cove source or manual
host changes. Browser-chat authors can deliver a folder; terminal Agents can
use `dev/pack`. Both paths target the same installable format.

Tarot and Review Book are platform test cases. A polished sample or a successful
Spike CLI run does not establish this product workflow. Primary acceptance must
include a fresh user-chosen App, beyond changing sample labels or seed records.
This can be a disposable authoring test, not a third polished official App.

Mini Apps carry their own HTML, CSS, JavaScript and assets. Cove supplies local
installation, instance SQLite, existing model tasks, an explicit handoff to
Chat and user-triggered App actions in Chat. The initial audience is the author
or their team importing trusted code. An Agent should build a useful interface
without learning a Cove UI DSL or requiring App-specific changes to the host.
The minimum product experience is an App-owned interactive screen, not a
host-generated record browser: authors choose layout, per-record images,
animation, click behavior, transient state and where model output appears.
Randomization, filtering, scoring and scheduling are ordinary application
JavaScript, not additions to a Cove expression language.

Use one package format: a directory containing `manifest.json`, an HTML entry
(such as `index.html` or `ui/index.html`) and local CSS/JS/images, optionally
packed as a ZIP-based `.coveapp`. Import accepts either that file or a selected
folder through a directory picker in Chrome/Safari; both use the same manifest,
path and size validation. A browser-only author can save the files into a
folder without a terminal or manual ZIP rename. The manifest declares identity,
semantic version, entry and requested AI/Chat capabilities. Optional action
declarations use `name`, `description` and `inputSchema`, in an MCP-shaped
declaration without implementing MCP. The schema root is an object with flat
string/number/integer/boolean properties, primitive enum values, required names
and string length/numeric range bounds. Reject nested objects, array-valued
inputs, `$ref`, `oneOf`, unknown fields and unsupported schema keywords at
installation; validate submitted values before dispatch. No embedded manifest
or build tool is required. Inline scripts, event handlers and styles work; all
dependencies must be packaged locally. Vite/React are optional, provided their
built output follows the same contract.

Cove serves `cove-sdk.js` for applications to reference with a script tag. Its
public surface is deliberately small:

| SDK | Purpose |
| --- | --- |
| `cove.sql` | Parameterized queries/writes, a transaction batch and atomic `migrate(steps)`. Applications create their own settings tables. |
| `cove.ai` | Adapt the existing App model-task API and grants; keep current target selection, local-only policy, cancellation and result retention. Cloud remains off by default. |
| `cove.actions.register(name, handler)` | Register a manifest-declared action. App buttons and the manual Chat picker share the same JavaScript handler. |
| `cove.chat.addToDraft(text)` | Append selected text to the host-bound originating draft. A standalone App targets global New chat. Preserve existing draft content and never send automatically. |
| Theme variables | Light/dark tokens and a small optional base stylesheet. Applications own layout, responsiveness and interaction. |

App UI runs in the normal browser workspace, not Quick Panel. App logic runs in
that UI frame; v1 adds no server-side JavaScript runtime. It communicates with
the trusted shell through `postMessage`. The shell checks `event.source`
against the current frame and matches request IDs; Go validates operation
parameters and grants. The shell attaches the instance identity from its own
mount context. App payloads cannot select a different instance or call
arbitrary host endpoints. Removing/replacing a frame invalidates its pending
requests.

Each instance owns one SQLite file. At startup, Apps call
`cove.sql.migrate([step1, step2, ...])`, where each immutable, append-only step
is an ordered batch of parameterized SQL statements. On one pinned connection
the host starts `BEGIN IMMEDIATE`, reads `user_version`, executes only missing
steps, updates the version and commits. On failure, the host explicitly rolls
back. A database version newer than the supplied steps is rejected. Apps await
migration before editable UI and never issue PRAGMA or transaction-control SQL
themselves. Concurrent tabs can migrate safely; no exclusive-page lease is
needed. Normal writes have no preview confirmation or automatic retry.
Inspect/reload after a lost acknowledgement before retrying.

The host binds each frame to an instance generation, as well as its release.
Serialize import, restore and upgrade with in-flight database operations;
reject new work during replacement and advance the generation before admitting
work again. Check it at execution, not just HTTP admission. Reject all
stale-frame requests with a refresh-required error, including after
same-release database imports. The App cannot choose the generation. No
heartbeats or takeover UI.

Use one draft-destination rule for both `addToDraft` and host result
attachment: the host binds the destination when opening the App. From a Chat
composer or its App/action panel, use that composer's draft; from a standalone
App page, use the global, ungrouped New chat draft. The App cannot supply a
conversation ID. If a bound target disappears or changes, reject the handoff
and ask the user to reopen the panel; never silently retarget it to the most
recent conversation. Accept plain UTF-8 text, at most 16 KiB per attachment, as
App-attributed reference data. Preserve existing text/files and reject overflow
without truncation. Focus the destination composer on success, navigating only
when necessary; respect navigation checks and leave the draft untouched on a
blocked handoff.

Manual Chat actions use a visible App frame in the initiating browser
workspace. The user selects an instance/action, fills the flat input form and
clicks Run. Freeze inputs for that invocation. If needed, show the App in a
visible panel and await migration/registration before dispatch; never use
another tab as an executor. App buttons and Chat invoke the same registered
handler and share SQL and AI grants. Complex displays remain inside the App's
own UI.

Success returns exactly one of two shapes: `{text: string}` or `{items:
[{label: string, detail?: string, content: string}]}`. Reject other shapes,
mixed envelopes and unknown fields. Limit each result to 100 items and 64 KiB
of UTF-8 JSON. Display text as plain text; display items as a checkbox list
with plain-text labels/details. Only explicitly selected `content` values are
joined and attached using the same 16 KiB draft handoff. Do not render HTML,
arbitrary JSON, record editors, result-to-action bindings or action chains. A
write can return a text acknowledgement. Errors use SDK errors.

Actions have normal instance access, without host-enforced read-only claims.
Closing the frame, timeout or generation change makes completion interrupted or
uncertain; do not automatically repeat SQL/AI work. Request IDs correlate
replies, without durable command receipts. Model-driven and hidden execution
remain out.

For AI, a revocable per-instance grant enables Cove-managed local models
without per-call review; the user selects the target in trusted Cove controls.
Cloud and compatible-endpoint calls require trusted review of input, model and
destination every time. Freeze approval to that request and target before
admission. Never silently switch from local to cloud. The current App task API
buffers Provider streaming and exposes status/final output, not text deltas. P0
shows running, cancel and final result; incremental text delivery is a later
SDK enhancement.

Reject a package version older than the instance's active version in the normal
update installer, before changing files, data or generation. Reject changed
content under the same version; exact reimports are a no-op. An older package
can create a new empty instance or be used through explicit recovery with its
matching database backup. Do not run an older App against newer data or reset
its database to make it open. Explain the backup-recovery path in the error.

Before upgrading, take a consistent backup with the existing driver's Backup
API and retain the previous App files. Then install the selected file and let
the App call its atomic startup migration. On failure, offer restore of the
previous database and App version. Export/import operates on an instance
database file; import backs up the selected instance before replacing its data.
Never copy a live database without accounting for WAL. There is no snapshot
retention service or statement-by-statement undo. Deleting an instance confirms
removal of its database and local backups, stops its work, invalidates frames
and closes connections before cleanup, including WAL/SHM files. Preserve other
instances, shared package resources still in use and previously exported files.

Keep HTTP adaptation, Chat generation ownership and persistence ownership as
specified in [the architecture](architecture.md). Canonical App sources live in
CoveWeb; generic fixtures can live in Cove. The host contains no Tarot, Kanban,
Review Book or Reading Inbox business rules.

## 2. Explicitly outside v1

- Chat actions executing without a visible App UI, hidden runtimes, server-side
  JavaScript, Workers for host-invoked commands, separate read/write invocation
  scopes, durable command receipts, background execution and model-driven tools.
- External MCP and scheduled jobs.
- Public-market security guarantees, public signing trust roots, deterministic
  archives, network permissions/proxies and remote executable code.
- Host KV, user attachments and guaranteed audio. Card images are package assets.
- An embedded Cove marketplace, signed-catalog installation/update checks and
  Open in Cove. V1 installation and manual updates use local file import.
- Porting every old official App. Withdraw legacy CoveWeb listings/downloads;
  the rewritten Japanese Review Book returns only after new-runtime acceptance.

The following table records the scope agreed on 2026-11-29 for beta.15.
Beta.16 subsequently added host-reviewed text file import/export and foreground
device speech for Apps. See [ADR 0079](adr/0079-add-user-mediated-app-host-tools.md).

| Original requirement | Beta.15 scope |
| --- | --- |
| `mac.selection.receive` | Mac Services selection import deferred; paste study text. |
| `mac.files.pick` | Native App file picker deferred; browser package import is separate. |
| Quick Panel shared action dispatcher | App UI and App action dispatch in Quick Panel deferred. |
| Models propose the same actions | Model-proposed/tool-driven actions deferred; user-selected actions only. |
| `speech.speak` | Host speech capability deferred; no guaranteed Japanese audio. |

Do not maintain the old DSL alongside the new runtime. Distribution of Apps
from untrusted authors needs a separate hardening scope before it opens,
including SQL authorizer/VFS controls, stronger resource isolation and archive
validation.

## 3. Safety baseline

Treat imported Apps as explicitly trusted executable code, with the trust
limitations of a browser extension. This is not equivalent to Chrome's
extension isolation and does not guarantee containment of malicious code.

1. **Isolate application documents.** Use both `sandbox="allow-scripts"` on the
   iframe and CSP `sandbox allow-scripts` on the document response. Omit
   `allow-same-origin`, popups, forms and top navigation. Apply isolation to every
   route that can serve an executable App document, including preview. This must
   hold when its URL is opened directly or in a duplicated tab, since Cove's
   session token is stored in Cove-origin sessionStorage. Allow inline App code
   and styles, and set `connect-src 'none'`. Use explicit release-scoped source
   paths, not `self`, for packaged resources; restrict external frame navigation
   in the parent CSP. Serve private package files under an unguessable installed-
   release resource base, not enumerable publisher/app/version paths; disable
   caching and directory listing and send `Referrer-Policy: no-referrer`. These
   URLs are private resource capabilities, not public assets or Cove session
   tokens. Scope module/font CORS to those non-credentialed resource routes and
   the SDK; never relax API CORS or expose instance databases. Verify actual loading in Chrome/Safari.
2. **Bind instance authority in the host.** Check the active frame source and
   host-bound instance on every forwarded request. Do not pass Cove session
   tokens to the iframe. Preserve existing API authentication and Origin checks;
   opaque-origin App requests cannot directly use privileged APIs.
3. **Separate instance databases.** The host chooses paths and keeps registry,
   grants and Chat data outside App databases. Retain modernc for this trusted
   v1: register an App-only driver, without global connection hooks on Cove's
   core driver. Use one open connection per instance (`SetMaxOpenConns(1)`) and
   pin it for each batch/migration. Initialize and verify `Limit(ATTACHED, 0)`
   and `max_page_count` before using every acquired/replacement connection;
   limiting the pool alone does not initialize reopened connections. Impose
   statement deadlines and bounded responses. Reject all App-issued PRAGMA,
   VACUUM, transaction-control and extension-loading requests, and reject
   unsupported/multiple-statement forms before preparing SQL. Cover comments and
   EXPLAIN prefixes rather than relying on a raw starts-with check. These are
   mistake-prevention measures, not a hostile-SQL sandbox: shared-process effects
   and temporary storage are not fully isolated. Do not claim an App can only
   damage its own data. Keep authorizer-capable driver selection out of v1 unless
   the Spike shows the basic trusted workflow cannot operate safely. See
   [SQLite authorization](https://sqlite.org/c3ref/set_authorizer.html) for later
   untrusted-SQL support.
4. **Keep Provider Keys out of Apps.** AI goes through the existing host task
   lifecycle and authorization. Keep real grant/model controls outside the frame;
   closing an App must not silently discard an admitted model result.
5. **Back up before upgrade.** A failed backup blocks the upgrade. Restore must
   affect only the selected instance. Existing Chat and Project data must survive.

For P0, check blocked Fetch, external images and external frame navigation in
Chrome, plus direct-document isolation, cross-instance requests, ATTACH denial,
key exposure, concurrent migration, connection replacement and backup/restore.
WebRTC is a documented residual egress risk; CSP does not guarantee zero
networking. UI loops may also stall a browser surface; v1 does not promise a
process/resource sandbox. Broader adversarial probing belongs before untrusted
distribution, not on this Spike's critical path.

Package checks cover required manifest fields/entry, safe relative paths,
zip-slip, symlinks/duplicate paths, file count and actual expanded bytes. Stop
extraction at the limit rather than trusting ZIP size metadata. Validate and
store HTML, scripts, styles and images together as one complete release;
install from staging so an upgrade cannot mix old and new resources. App
resources are not user data: replace program files on update while retaining
instance SQLite. Defer reproducible packing. Optional package signing and signer
pinning are implemented by ADR 0075; official key custody and fingerprint
publication remain distribution work.

## 4. Phases and acceptance

| Phase | Work | Done when |
| --- | --- | --- |
| P0 Spike | Replacement ADR; minimal Tarot package; free UI/resources, SDK, atomic SQLite migration, one AI request and backup/restore. Timebox to 1–2 weeks. | Chrome completes question → three distinct random cards → individual flips → interpretation under cards → save → reopen, with no Tarot-specific host code; the five baseline checks pass. |
| P1 Platform and author workflow | Supported Cove folder/file import/update; SDK/SQL/AI/actions; CoveWeb prompt, concise public guide and examples; `coveapp dev/pack`; visible Chat action panel. | An author using only the public kit builds a fresh App, previews/repairs it, imports it into the supported Cove build and upgrades it without losing data. Chrome/Safari and the two App integration workflows pass. |
| P2 Cutover | Retire remaining legacy DSL/renderer and old per-write previews; preserve published migrations and use a forward migration for any legacy-table removal; CoveWeb guide/listing/catalog cleanup. | Documentation and downloads match the supported runtime; existing data and installed Apps survive; existing CI passes; unsupported packages and unusable handoffs are withdrawn. |

The primary author workflow and the following integration requirements must
both pass. The public prompt must resolve documentation against its own deployed
origin, specify the supported host version, guide the Agent through errors and
return concrete files plus import steps. Test a user-requested feature change
and data-preserving update as part of the same author workflow. Do not direct
users to a developer-only harness as if it were normal Cove installation.

| Experience | Required outcome |
| --- | --- |
| Authored UI and resources | Import a complete package with its own HTML, CSS, JS and card images. Render the author's layout and images bound to each card, without schema-generated pages, an eight-image ceiling or host practice/title-field conventions. |
| Tarot interaction | Enter a question; shuffle/sample three distinct cards; show three cards horizontally at desktop widths and adapt to narrow screens. Clicking one flips only that card, preserving others' state. Later draws use fresh randomness rather than a fixed numbered lookup; repeated combinations remain statistically possible. |
| Tarot AI and persistence | Request interpretation for the actual question/cards through the SDK; show loading/error/cancel state and put the final interpretation beneath the cards, without moving to a generic task page. Save question, card identities/order and interpretation; reopening a history item reproduces that reading. Use licensed/original images. |
| Japanese Review Book | Paste material; generate/edit/save questions and answers; run App-defined due-date scheduling and save review progress. Reopening preserves edits/progress. No host practice renderer; question archive/unarchive is optional later work. |
| Manual Chat integration | Read: `listDue` returns items; select three questions and attach their content to the invoking draft. Write: submit `addQuestion(question, answer)` independently through its flat form, then see the new question in the App. Marking reviewed stays in the App UI. No action chaining. Verify both attachment entry points use the same opener-bound draft. |
| Lifecycle | Import folder or `.coveapp`, create two independent copies, reload/restart, and import a newer package without losing data. Reject normal downgrades without modifying the instance; test explicit matching-backup recovery and failed-upgrade recovery. |

`coveapp dev` previews the real sandbox and SDK; `pack` validates the manifest
and complete resource tree before archiving. Import uses the same validator.
Start independent-author acceptance from the exact CoveWeb copied prompt. Give
authors only the linked public guide, SDK and tools. They must
build and run these workflows without host source access or App-specific host
changes. Record browser results and screenshots in the PR, without a separate
attempt-log archive. CLI/manifest validation alone is insufficient; inspect the
rendered screens and interactions. Review Book is retained as the first
official App and a long-lived-data check; Kanban is a later
interaction-diversity check.

[ADR 0074](adr/0074-run-app-owned-mini-app-interfaces.md) replaces the runtime
decision in [ADR 0073](adr/0073-host-declarative-mini-apps-on-the-mac.md).
Beta.15 has established the published baseline above. Preserve both App and
non-App data through tested forward transitions from schema 32; the original
pre-release option to replace migrations no longer applies.

At the start of the work, mark the old CoveWeb build guide as being replaced.
Withdraw the old signed catalog together with its listings, Open in Cove links
and build checks; do not leave deployment dependent on an expiring catalog.
Replace `/apps` with an intentional empty state: Apps are being rebuilt, with a
link to the current build guide and a clear local-import path. Do not retain
broken install buttons or sample listings masquerading as supported downloads.
P2 publishes the replacement guide and origin-correct Copy prompt links. Future
CoveWeb downloads can distribute the new format without adding a local market.

Use existing CI for ordinary Cove regression, including required `make check`
and applicable Go/web/contract/script tests. Add only focused tests for new
runtime paths and the acceptance checks above. Run integration checks with a
temporary `COVE_DATA_DIR`. Put actual test results and sanitized screenshots in
the PR description; keep credentials and generated evidence out of Git.
