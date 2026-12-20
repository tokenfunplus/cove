# Browser App author workflow

The primary acceptance is a new personal App authored from CoveWeb's public
prompt, without changes to Cove business logic. Cove 0.1.0-beta.15 introduced
browser Apps. The beta.16 kit adds Chat workspaces and SDK 1.2 host tools.
For a self-contained example, follow the [author guide](browser-app-authoring.md)
and import the resulting folder in Cove.

## Author and install

For the Terminal steps, install Cove in Applications and add its bundled tools
to the current session. Adjust the path if your copy of Cove is elsewhere.

```sh
export PATH="/Applications/Cove.app/Contents/MacOS:$PATH"
```

1. Open CoveWeb `/build` and copy the prompt. Its Markdown URL must use that
   deployment's own origin, including on preview deployments.
2. Give the prompt and an idea to a fresh coding assistant. It reads the public
   browser author guide and produces a folder containing `manifest.json`, an
   HTML entry and local resources. It needs no host source checkout.
3. With a terminal, run `coveapp validate APP_DIRECTORY`,
   `coveapp dev APP_DIRECTORY`, and `coveapp pack APP_DIRECTORY APP.coveapp`.
   Keep output packages outside their source directory. Without a terminal,
   request the complete folder from the assistant instead.
4. In Cove, open Mini Apps and choose Import app or Import folder. Review the
   local author identity and optional access, then click Install app. Each copy
   receives an independent local database. New permissions and external AI require explicit opt-in.
   Updates preserve existing choices for capabilities that remain declared. Each external prompt still requires a destination review. Text
   generation follows the first active Chat model unless the copy has a model
   override in App settings.
5. Use the App and reopen it. Ordinary edits save through its own UI without a
   host confirmation for each write. A standalone Add to Chat appends to this
   window's empty, ungrouped New chat draft, preserving its existing text and
   attachments. Other unsent conversations block the handoff; open the App from
   that composer instead. In the Chat picker, both SDK additions and selected action results go to the opening
   composer. Nothing sends automatically.
6. Ask the assistant for a revision. It increases the version and appends SQL
   migration steps without editing the old steps. Reimport the new package,
   select the existing copy, and choose Back up & update. The copy identity and
   data remain; stale pages must refresh. Exact reimports do not update data.
7. App settings provides database/package export, database import, previous-version
   recovery, optional grants and saved AI outcomes. Import a database with its
   matching App version. Restore clears optional permissions and advances the
   generation. Deleting a copy removes its database and backups, not another
   copy's data.

To update a Tiny Notes copy installed from beta.15, import the starter folder
from beta.16 and choose **Back up & update** for the existing copy. Tiny Notes
1.1.0 keeps the notes saved with 1.0.0. File and speech permissions are optional.

## Independent experiment, 2026-11-29

A fresh independent Agent received only the public prompt/guide URL, the public
CLI binary and a private output directory. It was explicitly prohibited from
reading Cove or CoveWeb implementation source. The idea was **Focus Desk**:
three-column tasks, a timestamp-based focus timer, session reflections and a
weekly visual summary. AI inference is optional and was not needed by this App.

The Agent produced 1.0.0 and 1.1.0. The second release adds labels and a filter
through an appended migration. It tested task creation, menu movement, drag/drop,
timer persistence across preview restarts, notes, sessions and narrow layout.
Public-kit testing exposed an old-format pack check and an incomplete preview
SDK; both host/tool issues were fixed and the Agent revalidated and repacked.
Native form navigation is disabled by the sandbox, so the guide now explains
explicit `type="button"` click handlers rather than submit handlers. This was an iterative
build/test/repair experiment, not a claim of flawless first-attempt generation.

The coordinator then checked the normal Local Service in an isolated temporary
data directory, rather than treating the developer preview as installation:

- CoveWeb Copy prompt uses the current origin.
- Package review starts with optional permissions unselected.
- Installation, custom UI startup, task/note/session saving and reopening work.
- 1.0.0 to 1.1.0 updates the original copy and retains its data.
- The opaque App cannot read parent/session storage.
- App reference text reaches an unsent Chat draft.
- Manual Chat read results can be selected and attached; a separate write action
  creates a task visible in the App.
- Folder import creates an independent copy. Database export/import restores its
  content through a new generation; deleting that copy leaves the original intact.

The default browser harness uses a labelled local catalog fixture and performs
no inference. An optional acceptance run uses a real, keyless local compatible
endpoint with `COVE_TEST_MODEL_ENDPOINT`, and includes the unpublished Japanese
Review Book from `COVE_APP_REVIEW_BOOK_DIR`. On 2026-11-29 this expanded run passed
25 checks through the normal Local Service, including real Qwen question
generation, editing a candidate before saving, review scheduling and reopening,
three selected due questions, and a separate Chat write. It also checked that
App database restore and standalone reference handoff preserve the existing
unsent Chat draft. Pocket Tarot was then installed from its folder package in the
same normal service: eight draws varied and contained no duplicate cards,
individual flips and horizontal layout worked, a reviewed real-model request
rendered below the cards, and SQLite journal save/reopen restored the exact
cards and output. No App-specific host code was added. Model transport success does not guarantee correct answers;
candidates remain editable and require review. Repeated runs also produced weak
questions and incorrect Japanese spelling. The example proves integration, not
model-quality acceptance. A separate Chinese-question Tarot probe also observed
an English response from the small model; Chinese-answer quality is still open.
This is local compatible endpoint evidence, not managed-model or HTTPS cloud-model acceptance. Screenshots,
packages and the independent report are local artifacts under `.artifacts/browser-author/`; they are not committed media.

## Verification and remaining release work

Run `make check`, the Go race suite, Web/contract/script tests, and CoveWeb
`test:apps`, `check` and `build`. Build web assets before compiling a runnable
Local Service. Always use a temporary `COVE_DATA_DIR` for acceptance.

Chrome is exercised by this author/install experiment. Safari WebDriver session
creation was attempted but blocked because Allow remote automation is disabled
in Safari settings; Safari acceptance remains open. Native deferred capabilities
and live cloud-model acceptance are not implied.
The separate runtime Spike has its own real loopback-model evidence. Beta.16
adds user-reviewed text file import/export and foreground speech with a local
device voice. See the [author guide](browser-app-authoring.md) for grants,
supported formats and availability checks.

The normal Local Service retires the declarative endpoints. Legacy fixture
source/tests and old unpublished schema tables remain for a separate removal
pass; ordinary Chat databases are not reset. Official browser Apps, public
production deployment and signed distribution are separate release work. Legacy declarative
package downloads remain withdrawn. CoveWeb separates compatible stable browser
packages from workspace preview packages.

The repeatable coordinator harness is `scripts/test-browser-app-author-flow.mjs`.
Place the independently authored folders/packages under
`.artifacts/browser-author/author/`, build the normal service to
`.artifacts/browser-author/cove-local-service`, and set `COVEWEB_APP_AUTHOR_URL`
to the running local website. The harness starts its own temporary service and
headless Chrome profile; it never opens the user's normal data directory.

## Review fixes verified in the expanded run

The forwarding transport rejects reserved or unknown operation fields and boxed
operation names before HTTP dispatch; legitimate SQL and reviewed AI still work.
Failed consecutive upgrades retain the last working code/database recovery pair
across restarts. Host AI history retains up to 30 terminal outcomes per copy for
seven days after completion, leaves unsettled work intact, and is removed with
the App. Startup reconciliation removes history left by previously deleted
copies. These lifecycle cases also have Go regression coverage.

Required unchecked boolean inputs submit false. Runtime discovery failures show
an explicit retry/error rather than falling through to the retired interface.
CoveWeb's guide link and copied prompt both use the current origin, and its
sitemap excludes withdrawn App listings. Source examples are not public releases.

CI runs `COVE_BROWSER_SCENARIO=browser-apps` against the normal service for a
synthetic custom interface, data-preserving update, opaque-frame isolation,
standalone Chat draft and manual action. The portable
`scripts/test-browser-app-installation.mjs LOCAL_SERVICE` also checks the packaged
service on macOS. Retired DSL browser/native acceptance scenarios are no longer
release gates; native capabilities deferred in this iteration remain unverified.


## Review follow-up, 2026-11-29

The developer preview supports private launch descriptors with `--no-open`,
validated source reload, eight theme tokens, a narrow viewport, simulated drafts,
and manual actions using the normal validators. Its draft never touches private
conversations. AI disabled feedback occurs before review; SDK cancellation also
closes a pending review. `scripts/test-browser-app-preview.mjs COVEAPP_BINARY`
checks these paths with temporary data and a separate Chrome profile; its AI
is explicitly simulated, not real-model evidence.

Applied migration steps are checksum-verified in a host-reserved SQLite table.
Their SQL and normalized parameters are immutable, with step-numbered errors on
changes. Keeping the history inside the same transaction and snapshots avoids a
sidecar consistency window. Older experimental databases without this history
are not silently trusted or erased: retain an export and use a new test copy.
The public author guide lists SQL limits and pagination guidance; oversized
queries still fail explicitly rather than returning incomplete results.


PR review follow-up adds fault-injection coverage for interrupted database
replacement, retryable deletion, retained task history after failed deletion,
and verified model settlement replay after service restart. The browser helper
uses bounded DevTools commands, one readiness deadline, numeric loopback port
validation and data arguments for dynamic browser controls. App handoffs refuse
navigation away from unsaved interactive answers; session failures provide a
Launcher recovery link before querying the runtime inventory.


## Versioned-kit acceptance, 2026-12-01

At the time of this check, stable CoveWeb guides and starter files came from
the exact beta.15 release tag. Workspace guides used a separate preview kit
with file digests and a source revision. The default official downloads were
2.0.0, with 2.1.0 available as a preview.
The website checks stable manifest fields against its stable kit schema, and
checks both kit aliases against their immutable snapshots before building.

A fresh independent Agent used only the public stable prompt, guide, schema,
starter and tagged beta.15 CLI to build Plant Desk 1.0 and 1.1. Actual preview
revealed that a sandboxed submit handler did not run even with preventDefault;
the public prompt and current guide now require explicit click handlers.

Chromium acceptance against both the beta.15 tagged service and the current
service checked downloading exact stable bytes, installation, saving and reopening
a Japanese Review Book question, and installing Plant Desk. A plant and watering
history survived its 1.1 update; the new care note survived closing/reopening.
The current host also supplied dark theme correctly. Both hosts passed the
390px layout check. No real model invocation was needed or claimed for this App.
Screenshots and the independent App outputs remain outside tracked source.

The standard browser App scenario covers SDK readiness, method availability,
theme propagation, installed-copy migrations and manual Chat interactions.
The ordinary production browser scenario separately covers Chat regressions.
Safari, native capability acceptance and cloud inference remain separate gates.
