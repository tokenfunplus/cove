# Development

## Requirements

For the full application, use an Apple Silicon Mac with macOS 13+, Swift 5.10+ from Xcode (the XCTest suite requires a full Xcode installation), Go 1.26+, Node.js 24.22.1+, pnpm 10.11, Rust 1.96 with Cargo, rustfmt and Clippy (for search, pixel processing and Mili TTS), and `make`. Install JavaScript dependencies with `pnpm install --frozen-lockfile`.

Select Xcode 26 or later for `make dmg` to include screenshot table recognition. The packaged Launcher runs on macOS 13 or later and enables table recognition on macOS 26 or later.

Web, contract, Rust search and Go tests also run on Linux. The Launcher, Keychain adapter, and DMG require macOS. Unsupported platforms must explicitly use the test file store to exercise provider credentials.

Optional native model inference requires macOS 13.3 or later on Apple Silicon. `make build-service` also prepares the pinned llama.cpp helper. See [local inference acceptance](local-inference.md) for the opt-in real-download, retrieval, Chinese chat, streaming, memory, and stop checks.

For workspace field values, defaults, storage, Local Service flags, and environment variables, see the [configuration reference](configuration.md). Everyday setup and recovery questions are in the [FAQ](faq.md).

## Commands

| Command | Purpose |
| --- | --- |
| `make help` | List common tasks |
| `make version VERSION=x.y.z[-beta.N]` | Synchronize release metadata and increment the build number |
| `make start-local` / `make stop-local` | Build and open the Chat Surface / stop its service |
| `make build` | Build web assets, Go service, and Swift Launcher |
| `make check` | Repository conventions, generated types, TypeScript, Go formatting and analysis, Rust formatting and Clippy |
| `make build-search` | Build the locked Rust worker beside the Local Service in `.artifacts/` |
| `make check-search test-search` | Check formatting and Clippy, then run the Rust tokenization, ranking and protocol tests |
| `make test` | Contract, web, Rust search, Go race and Swift tests |
| `make test-contract test-web test-search test-service` | Portable test suite for Linux |
| `make test-web-browser` | Production Chromium acceptance with isolated service/Provider fixtures |
| `make test-lifecycle` | Isolated start, reuse, health, and shutdown checks |
| `make test-fuzz` | Fuzz text snapshots and Provider SSE parsing; 10 seconds per target by default |
| `make dmg` | Package an Apple Silicon app and DMG |
| `make test-package-macos` | Build and launch an isolated acceptance fixture |
| `make test-dmg` | Verify the DMG layout and reject damaged apps; requires the [pinned DMG tools](releasing.md) |
| `pnpm audit` | Inspect raw JavaScript dependency advisories |
| `pnpm run audit:dependencies` | Verify local parser patches and block unpatched moderate-or-higher advisories |

`make build-service` builds web assets first. Calling `scripts/go build` directly before a web build embeds an English setup page instead of the application. Generated assets live in `services/local-service/internal/webassets/content/dist/` and stay untracked.

`make test-service` sets `COVE_TEST_SEARCH_WORKER` to the absolute path of the built worker for Go integration tests. They use deterministic embedding fixtures and exercise the actual executable with library and Project sources. When running Go tests directly, set that variable to include these cases. No model download is required.

The Go wrapper sets a macOS 13 deployment target and matching cgo compiler/linker flags on macOS. Local builds can override `MACOSX_DEPLOYMENT_TARGET`; packaged builds use `LSMinimumSystemVersion` from the app's Info.plist. This prevents a newer build Mac from silently raising the Local Service's minimum OS above the Launcher's requirement.

See [local dependency patches](dependency-patches.md) before updating picomatch, Rollup, or the lockfile inventory.

When updating `modernc.org/sqlite`, match `modernc.org/libc` to the exact version in that SQLite release's `go.mod`. Cove uses the low-level SQLite callback API for phone access. Follow the [driver's version guidance](https://pkg.go.dev/modernc.org/sqlite#hdr-Fragile_modernc_org_libc_dependency) and run the persistence tests after changing either module.

For project-specific browser acceptance, use `COVE_BROWSER_SCENARIO=projects make test-web-browser`. The scenario checks creation, fixed-file upload, conversation moves, comparison inputs, immutable snapshots, preserved revision-conflict drafts, and reference-safe deletion with disposable data.

## Local API contracts

Edit the response schemas in `packages/api-contract/schemas/` and run
`pnpm run generate:contract`. Commit the corresponding `src/generated.ts`
changes with the schema. The generator covers settings, speech preferences,
Providers, attachments, Projects, Generation results and contexts, Batch
events and error envelopes. Keep command inputs and UI-only types in
`src/index.ts`. The Mini App manifest has a separate package validator.

`make check` compares generated types with the checked-in file.
`make test-contract` exercises the shared package. `make test-service` also
validates the HTTP responses, SSE payloads and fixtures against local
schemas. Extend `internal/api/contracts_test.go` when exposing new variants.
See [the service and contract decision](adr/0142-bind-application-services-and-check-wire-contracts.md).

## Phone runtime

Edit the seven assets under `public/phone/` and the document policies in
`lib/phone-policy.mjs` in CoveWeb. Run `pnpm phone:build` there. Review the
changes and the version in `phone-runtime.json`. The build prints the path
to a standalone bundle under `out/phone-runtime/<version>/`.
Use that exact directory for both commands in Cove.

```sh
node services/local-service/internal/phoneweb/sync.mjs "$BUNDLE"
node services/local-service/internal/phoneweb/sync.mjs "$BUNDLE" --check
node --test scripts/phone-runtime.test.mjs scripts/browser-sdk.test.mjs scripts/phone-camera.test.mjs
```

Keep the imported assets, manifest and generated policies together.
Run `pnpm check:phone` for an offline check. Both `make check` and
`pnpm build:web` run it automatically. To compare a candidate website
against the Mac, run `pnpm phone:check` in CoveWeb and pass its root
directory as `$BUNDLE` with `--check` in Cove. See
[ADR 0124](adr/0124-version-the-phone-runtime.md).

## Paired phone camera checks

Run `node --test scripts/browser-sdk.test.mjs` from the repository root,
`../../scripts/go test -race ./internal/appruntime ./internal/phone ./internal/phoneweb`
from `services/local-service`, and `swift test --filter PhoneAccessTests`
from `apps/macos`.

For the optional browser check, run a matching Cove Web test site with
a disposable mailbox on IPv4 loopback. Set `COVE_TEST_PHONE_SITE` to its
`http://127.0.0.1` origin including the port and `COVE_TEST_PHONE_APPS`
to the absolute path of its `tests/phone-interactive.mjs`. From
`services/local-service`, run
`../../scripts/go test -race -count=1 -run '^TestPhoneBrowserInteractive$' ./internal/phone`.
The Go test uses temporary copies and sends its one-time invitation
through a private pipe. Keep the URL and comparison code out of logs.

Before release, try a synthetic photo on iPhone Safari and Android Chrome
in both pairing modes. Verify camera denial, cancellation, switching
cameras, review and retake, the native picker, and disconnect during review.
Confirm **Allow All** checks camera access for eligible copies, editing
and deletion. Clear all and select just the copy and camera. Check that a
camera-only grant cannot save a record. Pair again with **Add photos and
edit records** to test a save and reopen the copy on the Mac.

## Brand assets

The editable wave mark is `apps/web/public/assets/cove-mark.svg`. Run `node scripts/generate-brand-assets.mjs` on macOS after editing it to refresh the SVG/PNG favicon, the macOS application icon source, and the monochrome menu-bar templates. The Chat Surface uses the same mark across the sidebar, welcome surface, empty state, and settings. Packaging derives the application icon's resolution variants from `apps/macos/Resources/AppIcon.svg`.

The Launcher resolves image and localization resources from its installed application bundle. Package acceptance temporarily hides the SwiftPM build resource directory, then restores it during cleanup, so an installed app cannot accidentally rely on resources left on the build machine. Avoid concurrent builds in that checkout while this acceptance test runs.

## Launcher menu

The Launcher uses a native menu, with infrequent options grouped into Launcher Settings, Troubleshooting, and Check for Updates. About Cove reads `CoveReleaseVersion` and includes a Release Notes link to `https://github.com/tokenfunplus/cove/releases/tag/v<version>`, retaining prerelease suffixes. New Chat, Settings, and Set Up Provider use a newly minted, one-time authenticated launch URL with an allowlisted `intent` query parameter. The Local Service includes the intent in the redirect fragment, and the Chat Surface dispatches it after its Browser Session is ready. New Chat calls the existing conversation creation action once; Provider setup selects the Provider settings section. Unknown fragments do not dispatch actions.

Login-item launch detection uses the launch Apple event; automatic login starts the service quietly, while manual launches and reopen actions open Chat. A failed service exposes Retry and Open Chat without requiring a troubleshooting submenu. Onboarding reads the secret-free control status asynchronously, including after service readiness and on a 15-second refresh. See [Launcher actions and onboarding](adr/0043-streamline-launcher-menu-and-onboarding.md).

Launch at Login uses `SMAppService.mainApp` and reports pending system approval. The optional global shortcut uses Carbon hot-key registration for Control-Option-C, stays off by default, and reports key conflicts without requesting Accessibility access. Troubleshooting diagnostics contain only version/build, macOS, architecture, and bounded service/option statuses; they exclude runtime URLs, tokens, keys, errors, and conversation data. The script tests exercise native icon rendering, authenticated destinations, release-tag mapping, and diagnostic privacy with Command Line Tools; the XCTest suite still requires full Xcode.

To check the Quick Panel on macOS, enable its shortcut and switch to another app. Press Control-Option-C and type without clicking. Press Escape and reopen the panel to verify that the draft and focus return. Drop a supported file from Finder, submit a question, then use Continue in Cove to open the saved conversation in the browser. Test pinning by switching apps with the panel visible. See [Quick Panel](adr/0059-add-the-macos-quick-panel.md).

On an Apple Silicon Mac with a WindowServer session, run `COVE_TEST_QUICK_PANEL=1 node --test scripts/quick-panel.test.mjs` for isolated native presentation checks. It compiles the production controller directly, checks background preparation, foreground level and keyboard input, restores an offscreen frame, and verifies hide/reopen retains the mounted surface. It uses no personal Local Service or Provider connection. Also verify menu invocation, another display, full screen, and Stage Manager manually.

Test **Ask Cove** with an installed Apple Silicon `Cove.app` and a temporary `COVE_DATA_DIR`. Select synthetic multiline text in TextEdit and invoke the service with Cove both quit and running. Verify that the selection appears in an editable Quick Panel draft and that the local test Provider receives it only after **Send**. With an unsent draft and an attachment already open, check that dismissal preserves both and that starting a new draft replaces them only after the user chooses that action. Check that an import waits while an answer is running and can be reviewed once the answer finishes.

## History search and update discovery

Studio uses authenticated `POST /api/studio/search` with a JSON body containing `query`, `archived`, `project_id` and an optional `source` of `all`, `chat`, `memory`, `canvas` or `audio`. The response contains `hits` with a source kind, item ID, title, optional excerpt and match reason. Chat results can carry a message ID. Saved library items carry their revision. A missing or incompatible worker returns literal matches with `ranking_unavailable`. See [Studio search](adr/0134-index-studio-search.md) for scope and limits. Run `make test-search test-service` to include the real worker.

[Saved recordings](adr/0135-save-searchable-audio.md) use authenticated `POST` and `GET /api/studio/audio` for saving and listing. Save a `file` with a name and base64 data alongside timed `segments` with start, end and text. Use `GET` or `DELETE /api/studio/audio/{id}` for detail and removal. Audio search hits add `segment_index`, `start` and `end` in seconds.

Document search accepts `semantic` (default), `hybrid`, or [`approximate`](adr/0136-add-approximate-vector-search.md) in `mode`. Compare warm searches with a synthetic embedder after `make build-search` from the repository root.

```sh
cd services/local-service
COVE_TEST_SEARCH_WORKER="$PWD/../../.artifacts/cove-search" ../../scripts/go test ./internal/retrieval -run '^$' -bench BenchmarkDocumentCandidates -benchtime=300x -count=3
```

Schema version 16 builds a local FTS5 trigram index for existing message bodies. See [ADR-0031](adr/0031-index-local-history-substring-search.md) for migration, short-query fallback, and storage compatibility. To measure synthetic phrase searches, run `cd services/local-service && ../../scripts/go test ./internal/persistence -run '^$' -bench BenchmarkConversationSearchIndexed -benchtime=5x -benchmem`.

The stable update action reads the existing manifest; the explicit beta action inspects up to 100 recent official GitHub releases and chooses the newest eligible beta, release candidate, or stable version using SemVer precedence. Both compare against the full `CoveReleaseVersion`, ignore current/older candidates, and perform discovery only. Missing metadata and network failures offer an official Releases fallback. See [update channels](adr/0030-discover-prereleases-only-through-explicit-beta-checks.md).

Local search uses `GET /api/conversations/search?q=...&archived=...` behind the Browser Session, Chat, and persistence boundaries. Queries contain at most 256 Unicode characters and return at most 50 conversations with bounded excerpts and message identifiers. Queries are debounced and cancelled on replacement. SQLite narrows longer body queries through the local index, then verifies literal Unicode substrings. Chat applies a three-second deadline. See [local navigation](adr/0029-keep-history-search-and-draft-navigation-local.md).

## Chat storage and rendering compatibility

Beta 29 migrates the schema 16 database through schema 38. The upgrade from version 37 shares saved memories between Studio and Tasks. The upgrade from version 36 builds a partial prompt index and backfills attachment headers one batch at a time in the migration transaction. Large libraries may take longer on first launch. Back up the database before upgrading if an older build will be needed. Schema 20 adds separate Debate Session, turn, and intervention records; schema 21 protects persisted summary and budget controls from older services. Schema 22 adds Web search settings, attempt policy, tool traces, and saved evidence. Schema 23 adds Projects, independent project context snapshots, fixed-source blobs and owning references. Schema 24 indexes project provenance and blob ownership lookups. Schema 25 adds the explicit local document library and embedding indexes. Schema 26 adds Project material use, scoped vector indexes, and saved local-only execution policy. Schema 27 adds independent local speech preferences and per-model voice profiles. Schema 28 stores refreshed PDF page text with its Project search index. Schema 29 stores interactive card definitions, values, revisions, and their submitted batch IDs. Selected answers retain cited web source text in later context. See [Debate mode](debate.md), [ADR-0037](adr/0037-add-service-owned-continuous-debate-sessions.md), and [ADR-0062](adr/0062-improve-pdf-extraction-and-local-search-review.md).

Image attachments upgrade schema 32 to 33. Image-only turns have an empty user message body. The updated search triggers handle that case and preserve existing history. Reverting to a schema-32 service requires a pre-upgrade backup. See [screen captures](adr/0078-import-screen-regions-into-quick-panel.md).

Beta 15 upgraded schema 29 directly to schema 32 in one additive migration.
Beta 16 then applies the image attachment migration to schema 33. Unreleased
schema 30/31 databases are rejected: export with the earlier development build
before resetting those development databases. The service never clears them
automatically.

| Schema | Added data | Historical behavior |
| --- | --- | --- |
| 17 | Optional per-attempt Generation Metrics | Missing timing and usage stay unavailable; they are not backfilled as zero. |
| 18 | Separate assistant Message reasoning | Existing rows default to empty reasoning. Unmarked prose is not reclassified. |
| 19 | Independent conversation-branch provenance | Edited prompts copy only their immutable selected context, with independent message, Generation, and attachment ownership. |
| 20 | Separate Debate Sessions, turns, and interventions | Ordinary context is unchanged; interrupted debates recover paused. |
| 21 | Debate summaries, cumulative usage budgets, and pacing | Existing sessions keep summaries and automatic pause off. Older services reject the schema rather than ignore the controls. |
| 22 | Web search settings, immutable attempt policy, tool traces, and saved evidence | Existing conversations keep search off unless enabled in this browser. Older services reject the upgraded schema. |
| 23 | Projects, fixed-source ownership and independent Batch payloads | Existing Conversations stay ungrouped. |
| 24 | Indexed project provenance and blob references | Existing payloads remain byte-for-byte unchanged. |
| 25 | Local document originals and embedding indexes | Projects and historical payloads remain unchanged; unreleased local-only schema-23 previews also upgrade without discarding their library. |
| 26 | Project material use, scoped vectors and local-only Batch policy | Existing materials stay Always include; frozen payloads remain unchanged. |
| 27 | Local speech preferences and per-model voice profiles | Existing databases start with default speech settings. |
| 28 | Refreshed PDF source snapshots for Project search indexes | Existing indexes use the saved Project source snapshot until refreshed. Saved conversations and original files are retained. |
| 29 | Interactive card definitions, saved values, and submission state | Existing chat history stays readable. Earlier Cove builds reject the upgraded database. |
| 32 | Mini App packages, instances, scoped records, attachments, task/receipt history, conversation scopes, activity and per-instance cloud permission | One additive migration from schema 29 preserves existing Chat data. Cloud access starts off. Compact fingerprints retain write idempotency after detailed results expire; browser-task receipts use request metadata. Earlier services reject this schema. |
| 33 | Image-only user messages and updated history search triggers | Existing conversations are retained. Returning to beta 15 requires a pre-upgrade backup. |
| 34 | Durable Chat, Browser and Debate history types | [ADR-0092](adr/0092-identify-browser-conversations-in-history.md) covers extension turn detection. Returning to beta 23 requires a pre-upgrade backup. |
| 35 | Personal and project canvases, saved versions and memories | [ADR 0105](adr/0105-save-canvas-versions-and-explicit-memories.md) describes independent retention. Back up before upgrading from Beta 25. |
| 36 | Explicit visual reply snapshots and independent copies in Mini Apps | [ADR 0108](adr/0108-extend-visual-replies-and-save-local-views.md) describes revision checks and deletion rules. Existing replies start with their original values. |
| 37 | Segmented history and attachment headers | First launch builds a prompt index and fills in attachment headers. Returning to Beta 26 requires a pre-upgrade backup. |
| 38 | Reviewed tasks and shared memory | Import preview task records and keep personal and project memories in Studio. Returning to Beta 28 or earlier requires a pre-upgrade backup. |
| 39 | Studio search indexes | Backfill chat titles and current library text on first open. Returning to Beta 31 or earlier requires a pre-upgrade backup. |
| 40 | [Personal recordings](adr/0135-save-searchable-audio.md) | Starts empty. Explicit saves add audio and searchable transcript intervals. |
| 41 | [Document graph caches](adr/0136-add-approximate-vector-search.md) | Existing embeddings stay usable. Approximate search builds graphs on demand. |

Migrations run transactionally under persistence. An older service rejects a database with a newer schema. See ADRs [0032](adr/0032-add-answer-tools-and-generation-measurements.md), [0033](adr/0033-separate-provider-reasoning-from-answer-text.md), and [0035](adr/0035-improve-model-selection-reading-and-edited-prompt-branches.md).

Before copying or restoring data, quit Cove and run `make stop-local` in every checkout where you used `make start-local`. Each checkout tracks its own service. Stop manually launched services too. Confirm that all relevant `cove-local-service` processes have exited. Keep [separate backups](releases/0.1.0-beta.32.md#before-upgrading) of the Mac app's data directory and any distinct directories used with `COVE_DATA_DIR` or `--data-dir`.

After a successful shutdown request, `make stop-local` waits for the recorded process to exit. A timeout returns an error and preserves the state file. Wait for the process to exit and retry `make stop-local` before starting another service, copying data or restoring a backup.

The existing message submission accepts optional `edit_of_batch_id`; the returned Batch identifies its new branch Conversation. Separate reasoning, metrics, and branch provenance are additive API fields. HTTP adapts the request, Chat owns generation and context validation, and persistence owns copying and transactions. Raw request/response entities used by signature verification stay unchanged.

Assistant Markdown protects math before emphasis parsing, bundles KaTeX 0.19.1 with local fonts, and preserves the original source for copying and export. Incomplete or unsupported expressions use escaped source. Typesetting is bounded to 16,000 UTF-16 code units, 1,000 macro expansions, and 20em user-defined sizes per expression. Trust-requiring commands are denied and macro state is isolated. Generated positioning attributes are parsed as inert data and applied through CSSOM, preserving the existing CSP. See [ADR-0036](adr/0036-render-local-math-in-assistant-markdown.md).

Model brand SVGs are vendored locally with their MIT license. The existing catalog request supplies optional model details; no separate price service is added. Favorite/recent model identifiers, named combinations, and manual cost rates use browser storage. Working drafts remain window-local. Themed Radix Popover/Select controls preserve nested Escape and focus behavior in the workspace and Provider settings. See [catalog presentation](adr/0034-show-provider-model-catalog-details-and-local-brand-icons.md).

### Local backup commands

Each Local Service holds an exclusive lock on its data directory. Browser windows can share one service. For concurrent development services use distinct `COVE_DATA_DIR` directories. The Mac Launcher and `make start-local` extend their startup wait when the service announces a pre-upgrade backup.

With the service stopped, use the same executable and data directory as normal startup. For a source build, run `make build-service` first. To create and inspect a backup in an existing development directory, run

```sh
.artifacts/cove-local-service --data-dir /absolute/path/to/fixture --backup
.artifacts/cove-local-service --data-dir /absolute/path/to/fixture --list-backups
```

To replace that directory's saved work with a trusted copy, run the same executable with `--data-dir /absolute/path/to/fixture --restore-backup <id>`, substituting the listed UUID. The commands open no listener. Restore checks the copy and migrates it to the current schema, then retains the displaced stores as another backup. For a downgrade retain a separate compatible copy of the entire stopped-service directory. See [ADR 0118](adr/0118-back-up-and-restore-local-work.md).

### Encrypted data volume

On macOS quit every Cove instance, stop local services and make a verified offline backup of the entire data directory before opting in. Run the same signed Local Service executable that will open the vault. Run `cove-local-service -protect-data -data-dir /absolute/path/to/cove` once. Omit `-data-dir` to use the normal Application Support location. Allow enough room for a second copy. This command never starts the HTTP service.

The command creates an AES-256 APFS sparse bundle (128 GiB logical limit), stores a random key under `io.github.tokenfunplus.cove.data-volume` in the login Keychain, copies the main and Browser App databases and checks their files before and after remounting. This development build also moves **Cove Backups** into the protected volume. Only verified originals are removed. Removal is not secure erasure. The encrypted volume is mounted while the service runs. It does not protect data from a process running as the same logged-in user. Downloads, browser state, test credentials, external exports and backups outside the volume are excluded.

Keep the Keychain entry and an independent protected backup. Losing the key makes the volume inaccessible. Do not open this directory in an older binary. After a crash, with every service stopped, detach any remaining `.cove-volume` mount before restarting. A missing key, invalid marker or incomplete migration blocks startup. If cleanup alone was interrupted, verify your backup and rerun the command. Conflicting copies are never merged. For an incomplete migration, preserve the failed directory and restore the entire stopped-service backup into a separate empty directory. Back up a protected directory only after detaching, including `.cove-vault` and the entire sparse bundle.

Run `COVE_TEST_DISK_IMAGE=1 ../../scripts/go test -count=1 ./internal/vault` from the service directory to exercise the macOS volume lifecycle with temporary files and an in-memory key store.

## Local code signing

On macOS, `make build-service` signs and verifies the Local Service after compilation, so `make start-local` uses the same signing path. The signing identifier is always `io.github.tokenfunplus.cove.local-service`. With no explicit selection, the build uses a single valid Developer ID Application identity, or a single Apple Development identity if no Developer ID identity exists. Multiple identities of the preferred type require an explicit selection:

```sh
export COVE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID)"
make build-service
```

The variable also accepts a certificate fingerprint. Certificate names and fingerprints are resolved from the local keychain and are never written into tracked project configuration. Machines without either identity type retain ad-hoc signing; set `COVE_SIGNING_IDENTITY=-` to request that mode explicitly for isolated fixtures. A selected identity's signing or verification failure stops the build. Linux builds skip this macOS step.

Certificate-backed local builds use Hardened Runtime and omit a secure timestamp to work offline. They do not submit software for notarization. Distributable packages use the separate timestamped signing and notarization flow in [releasing.md](releasing.md).

Switching from an ad-hoc build to a certificate-backed build changes the service identity once. Existing Provider Key access controls may need to authorize the new identity; subsequent builds with the same signing identity and identifier preserve that identity. Signing does not change stored Provider Keys or their access controls. See [ADR-0024](adr/0024-sign-local-service-builds-with-stable-identities.md).

Use the default certificate-backed signing path for development sessions that read real Provider Keys. `COVE_SIGNING_IDENTITY=-` is suitable for isolated fixtures; repeatedly rebuilding it changes the identity recognized by Keychain. Do not use a plaintext secret store or broaden item access controls to work around a signing authorization. Provider catalog failures do not retry on focus or reconnect; after granting access, use the Provider's explicit connection test to recover its catalog. Successful key reads are reused within the running service; restart after changing an existing key outside Cove. See [ADR-0026](adr/0026-reuse-authorized-keychain-reads-without-passive-retries.md).

## Security checks and fuzzing

The [CodeQL workflow](../.github/workflows/codeql.yml) analyzes Go and JavaScript/TypeScript on pull requests, pushes to `main`, and a weekly schedule. The Go job builds embedded web assets before initializing analysis and explicitly builds the Local Service module. JavaScript/TypeScript analysis reads source directly. Results appear in GitHub code scanning.

`make test-fuzz` actively mutates synthetic inputs for three Go targets. Text parsing checks snapshot byte ownership, extraction bounds, Unicode, and stable source-line citations. Provider parsing checks malformed JSON and sanitized errors, while a stream round trip checks content, line endings, completion, and finish reasons. CI runs each target for ten seconds; use `make test-fuzz FUZZ_TIME=1m` for a longer local session. A failing input is saved by Go under the owning package's `testdata/fuzz/` directory; retain reproducible failures as regression inputs. Normal Go tests also run the seed corpus.

The local startup command requests browser launch tokens through a fixed Node HTTP helper. It accepts only loopback service origins, does not follow redirects, bounds response size and request duration, and reads the control token from standard input. It never evaluates the response as code or prints failed response bodies.

## Frontend tests

Unit and component tests live beside the module they exercise as `*.test.ts` or `*.test.tsx`. The workspace integration suite lives in `pages/ChatPage.interactions.test.tsx`; it mounts the application with controlled API/inference boundaries. Shared synthetic records belong in `src/test/` and are never imported by production code. Production browser acceptance remains in `apps/web/e2e/`.

Tests are development checks and are excluded from the application import graph. Preserve behavioral, accessibility, protocol, and failure-recovery coverage when reorganizing them. Remove tests that exercise retired code rather than retaining obsolete production helpers solely for those tests. TypeScript checks unused locals and parameters as part of every normal check/build.

### Chat workspace

The main composer hosts the searchable model control from the workspace selector. The same selector handles model recovery, saved combinations and comparison setup. The destination line below the input reflects the current recipients. The answer header opens the saved response details. The day and night Continuum illustrations are bundled with the web assets.

Below 620 CSS pixels of available comparison space, a model switcher shows one reply at a time. Switching replies leaves the next-turn context unchanged. The composer shows the current choice and allows explicit selection of an eligible viewed reply. On narrow screens the destination summary opens the complete recipient list. The main browser scenario checks these layouts, and the history scenario covers the sidebar on desktop and mobile.

Run `COVE_BROWSER_SCENARIO=visual-replies make test-web-browser` to check Explore, illustrated choices, agenda adjustments, saved states, cross-window conflicts during version changes, draft preservation, quote restoration, and reading preferences with a synthetic Provider. The scenario checks the number of submitted requests. The three original illustrated cover backgrounds in `src/assets/idea-*.webp` are bundled with the two lighthouse scenes. Chat also renders Markdown block quotes and simple tables locally. See [ADR-0094](adr/0094-keep-visual-replies-and-highlights-local.md) for ownership and storage boundaries.

### Focus mode

Focus is available beside Compare. It hides the sidebar, compacts the header and composer, and widens comparison responses. Exit Focus or Escape restores the normal layout and prior sidebar state. Escape dismisses an open dialog first and does not exit while the user is composing with an input method.

Focus is in-memory presentation state. It preserves drafts, attachments, model selection, active streams, and answer-selection requirements, without writing settings or changing Generation commands. The composer grows for multiline drafts and attachments. Model headers stay visible while reading long comparisons. Provider identity and verification remain available in the responses and the header's privacy action. The desktop conversation-search shortcut leaves Focus and reveals the sidebar search.

Browser acceptance covers desktop/mobile layout, response-space gains, nested Escape handling, stream cancellation, long-answer reading position, and the adaptive Jump to latest position. Component tests cover draft/file preservation and keyboard focus restoration.

Debate has its own Focus header entry, participant activity strip, emphasized transcript cards, and an on-demand live brief. It shares window-local Focus state and Escape handling, and switching presentation must not remount a browser inference worker. After `make build-service`, run the focused synthetic browser scenario with `COVE_BROWSER_SCENARIO=debate-focus node apps/web/e2e/acceptance.mjs`. Evidence is written to the normal browser artifact directory. The scenario uses temporary data, a fake Provider, and an isolated browser profile; it checks responsive light/dark layouts, draft and reading-anchor preservation, nested dialogs, and inference counts.

### History filters

The history toolbar has a focused browser scenario: after building web assets and a Local Service, run `COVE_BROWSER_SCENARIO=history node apps/web/e2e/acceptance.mjs`. It uses only the harness's temporary SQLite data, synthetic Provider, and isolated browser profile. It exercises combined date/type filters, search, pin/archive scope, persisted enum preferences, status reconciliation without navigation, and nested mobile filter menus. `COVE_BROWSER_SERVICE_BIN` can point the harness at a separate fixture executable.

### Long conversations

After building the web assets and Local Service, run `COVE_BROWSER_SCENARIO=long-history node apps/web/e2e/acceptance.mjs`. The harness seeds 500 short, variable-height turns in a disposable database. Five cache-disabled reloads report navigation to the first frame showing the last answer, decoded JavaScript bytes and decoded conversation response bytes. The harness checks that only 40 turns, 40 question titles and the initial script arrive on first load. Set `COVE_HISTORY_TURNS=5000 COVE_HISTORY_MEASURE_ONLY=1` to measure a larger thread and jump to its midpoint without opening the full transcript. It also checks direct jumps, cross-page scrolling, resizing, restoring both questions and answers after reload, switching history modes, uncached search, complete JSON export, narrow layout and comparison selection. It measures cumulative Chrome script work across 30 input events after warm-up. The duration is a diagnostic rather than a pass threshold. To measure a previous paged build with a complete title index using the same fixture, set `COVE_BROWSER_SERVICE_BIN` to that binary and run the same harness with `COVE_BROWSER_SCENARIO=long-history-baseline`.

For service-only measurements run `../../scripts/go test ./internal/persistence -run '^$' -bench '^Benchmark(ConversationPages|AttachmentPage)$' -benchmem -benchtime=50x -count=3` from `services/local-service`. Both fixtures include saved Batches and Targets. The attachment benchmark compares inline and deferred reads for 40 turns with a 48,000-byte text file each and measures one explicit snapshot read. The browser fixture intentionally isolates message history and uses a synthetic Provider for its final comparison. Use the `library-settings` browser scenario to check the modules requested before and after opening Settings and individual tabs.

After `make build-service`, run `bash scripts/test-chat-performance.sh` to reproduce the CI checks. Both history scenarios use 5,000 synthetic turns. The median of five cold openings must stay under 500 ms on shared runners. The decoded JavaScript limits are 1,100,000 bytes for two models and 1,150,000 bytes for one. The synthetic first page must fit in 64 KiB. The instrumented service checks both model counts for render regressions and verifies saved output. The script restores the normal web assets on exit. Avoid concurrent builds in the same checkout.

Use `COVE_BROWSER_SCENARIO=long-history-single` to measure the same opening with one selected model. This waits for the inline search control and counts its dependencies. Compare total decoded script bytes as well as the entry file. The two-model scenario keeps the full picker closed until the user asks for it.

### Streaming render checks

The optional probe counts component calls in a dedicated production-mode build. Run it from the repository root after installing dependencies. Build the normal assets again before packaging. The probe service embeds its own copy of the instrumented assets.

```sh
mkdir -p .artifacts
(cd apps/web && node e2e/build-render-probe.mjs)
(cd services/local-service && ../../scripts/go build -o ../../.artifacts/cove-render-probe ./cmd/cove-local-service)
make build-web
COVE_BROWSER_SERVICE_BIN=.artifacts/cove-render-probe COVE_BROWSER_SCENARIO=stream-render node apps/web/e2e/acceptance.mjs
COVE_BROWSER_SERVICE_BIN=.artifacts/cove-render-probe COVE_BROWSER_SCENARIO=stream-render-single node apps/web/e2e/acceptance.mjs
```

The fixture seeds 500 turns, warms up five deltas, then acknowledges each of 36 further visible text updates before sending the next. In a comparison, the second model stays connected with an unchanged answer. The harness checks the saved text and rejects renders of the workspace, history articles, composer and comparison controls during the measured interval. Use `COVE_RENDER_BASELINE=1` only to record a pre-optimization probe build with the same instrumentation. Compare cumulative Chrome script and task time across repeated runs on the same machine. Start, verification and completion transitions are outside this interval.

### Conversation timeline

The timeline beside the message list has one marker per user turn in its current segment, including Model Comparisons. In compact mode the rail follows a window of up to 40 turns. Open Outline to browse earlier or later segments or enter a one-based turn number. A bookmark or decision outside the working set resolves by its saved message ID. Its active marker follows the reading position. Hover or keyboard-focus a marker for a plain-text title and answer excerpt. A short dwell requests the corresponding page if needed. Click to jump and use the preview bookmark to save or remove that position. The preview remains interactive across the gap to the rail; Escape dismisses it before leaving Focus.

Bookmarks store only conversation/message identifiers in browser local storage, separately for each conversation. They survive reloads in the same browser profile and Local Service origin; they are not included in database backups or exports. Clearing browser data removes them. If browser storage is unavailable, the preview reports that a bookmark lasts for the current session only. Previews do not contact a Provider or change generation context.

## Browser acceptance

`make test-web-browser` builds the embedded production application and drives Chromium through the DevTools protocol. The fixture creates its own service, loopback Provider, disposable credentials, browser profile, and temporary data directory, then removes them on exit. It never reads personal conversations or Provider Keys. Chrome on macOS is the default browser; set `COVE_BROWSER_BIN` to a compatible Chromium executable on another platform. Port 19520 must be available.

Screenshots and the accessibility report are written to `.artifacts/frontend-acceptance/` (override with `COVE_BROWSER_ARTIFACT_DIR`). The suite checks authenticated startup, native control interactions, all skins, appearance persistence/system changes, responsive layouts, comparison selection and frozen context, retries/stops, conversation management, exports, settings, Provider/key maintenance, reduced motion, and WCAG rule violations on welcome/settings surfaces in every skin and appearance. Inference protocol and failure transitions also have focused unit/service coverage; real NearAI verification requires a separate disposable live credential.

The harness starts Chrome on a blank page, waits up to 60 seconds for its debugging endpoint and page target, then requests a fresh one-time launch token and navigates to Cove. Slow browser startup does not consume the token's 45-second lifetime. Startup failures report the readiness phase and bounded, redacted browser diagnostics.

The chat regressions also cover side questions and reviewed workbench revisions, response details, structured reasoning collapse and reload, model catalog metadata and local icons, favorites/filters/model combinations, independent edited-prompt branches, and local math in single answers and comparison columns. Filter checks use real themed menu interactions in the workspace and Provider settings, including nested Escape and a 390px viewport. Math checks exercise partial streams, saved raw source, local font loading, long-expression scrolling, accessible notation, and the production CSP without new policy violations.

Linux CI runs the installed Chrome or Chromium inside `dbus-run-session` to provide a temporary session bus. It uploads the synthetic browser evidence for seven days, including on failure when artifacts are available.

## Local state and credentials

The service stores `cove.sqlite` under `~/Library/Application Support/cove/` and Provider Keys in macOS Keychain by default. Development process state and logs live under `.artifacts/` with owner-only permissions. Treat them as sensitive.

For an isolated session:

```sh
export COVE_DATA_DIR="$(mktemp -d)"
make start-local
make stop-local
```

`COVE_DATA_DIR` changes the database and file-store location; Keychain remains an operating-system store. The service also accepts `--data-dir /absolute/path`. To avoid Keychain in an isolated test, explicitly set `COVE_INSECURE_FILE_SECRET_STORE=1`. This writes plaintext keys to `insecure-test-provider-secrets.json` with mode `0600`; use disposable credentials. Stop the service before changing storage mode or data directory.

Integration fixtures configure temporary directories. Never point tests at personal history or share runtime state files.

## Troubleshooting

For installation, Provider setup, file chat, and comparison behavior, see the [user guide](user-guide.md). The current beta's compatibility and update notes are in [0.1.0-beta.32](releases/0.1.0-beta.32.md).

- **Expired browser session:** reopen with `make start-local` or the Launcher. Restarting the service invalidates sessions.
- **Provider unavailable:** verify endpoint, authentication, model catalog, and availability. The NearAI preset uses the fixed production endpoint `https://cloud-api.near.ai`.
- **Stale interface:** run `make build-service` and restart. Assets are embedded at Go compile time.
- **Go missing:** put a working Go executable on `PATH`; `scripts/go` also supports Homebrew or goenv.
- **Linux development:** use portable targets and the explicit file-store option; SwiftUI and Keychain are unavailable.

Read `CONTEXT.md` and relevant decisions in `docs/adr/` when changing domain behavior.

Local speech adds a `build-speech-runtime` step to `build-service`. The pinned build downloads sherpa-onnx, Pocket TTS, CMake, and eSpeak NG source into ignored `.artifacts/speech`, then compiles native ARM64 adapters. It requires Apple's command line tools; end users receive bundled workers and do not need these build tools. Use `COVE_SPEECH_RUNTIME` only for development overrides. Details and native acceptance variables are in [Local speech](local-speech.md).

### Local capability recovery

After building web assets and an isolated Local Service executable, run `COVE_BROWSER_SCENARIO=local-capabilities node apps/web/e2e/acceptance.mjs`. `COVE_BROWSER_SERVICE_BIN` can select the isolated executable. The scenario uses disposable data and verifies speech draft retention, empty preview editing, similarity controls, and desktop/mobile layouts. Native model inference and audio quality remain separate opt-in gates.

For a real offline playback check, point `COVE_TEST_SPEECH_MODELS` at an installed model directory containing Kitten Nano and Melo Chinese/English. Set `COVE_SPEECH_RUNTIME` to the absolute path of the bundled speech workers. Run `COVE_BROWSER_SCENARIO=speech-playback node apps/web/e2e/acceptance.mjs` with `COVE_BROWSER_SERVICE_BIN` set to the built service. The scenario copies those two bundles into a disposable profile, uses a loopback chat fixture and checks live ranges, mixed-language synthesis, replay, cache hits and three export formats in a muted browser.

## Mini App authors

Normal startup uses the App-owned browser runtime and retires the declarative
endpoints. Start with the [browser App author guide](browser-app-authoring.md)
and [installation workflow](browser-app-workflow.md). The separate
[P0 Spike guide](mini-app-runtime-spike.md) documents the earlier isolated probe.
The [legacy fixture guide](mini-apps.md) applies only to retired DSL tests.

### Task acceptance on a Mac

The default task scenario checks an empty inventory and creates disposable
apps from different publishers. It needs no downloaded packages. For additional
integration coverage with the packaged service and a temporary data directory,
point `COVE_BROWSER_TASK_PACKAGES` at the five local candidate packages
and `COVE_TASK_MODEL_DIR` at a models folder containing `pp-ocrv6-small`
and `qwen-small-chat`. The harness copies only these two model directories
into a fresh test profile. It measures OCR on five rendered examples, checks
the parsed fields and tests four local transforms for preserved values.
Review the transform text in the evidence directory for translation quality.

```sh
export COVE_BROWSER_SERVICE_BIN="$PWD/.artifacts/Cove.app/Contents/Resources/cove-local-service"
export COVE_BROWSER_TASK_PACKAGES="$PWD/.artifacts/task-apps"
export COVE_TASK_MODEL_DIR="$COVE_DATA_DIR/models"
COVE_BROWSER_SCENARIO=tasks pnpm --filter @cove/web test:browser
COVE_BROWSER_SCENARIO=local-suggestions pnpm --filter @cove/web test:browser
```

Omit the model variable to skip native inference and the packages variable
to skip installed App handoff. These narrower runs do not cover those paths.

### Mini App acceptance on a Mac

Run the packaged-service checks against the installed Local Service. The scripts
use temporary data to test importing an App, retaining a copy across an update,
and keeping ordinary Chat available when App storage fails to initialize.

```sh
service=/Applications/Cove.app/Contents/Resources/cove-local-service
node scripts/test-browser-app-installation.mjs "$service"
node scripts/test-browser-app-startup.mjs "$service"
```

The browser acceptance scenario `browser-apps` exercises the App sandbox, SDK
and manual Chat actions. See the [author workflow and recorded acceptance](browser-app-workflow.md)
for the real local-model and upgrade checks.

## Browser App author workflow

See the [browser author guide](browser-app-authoring.md) and the
[workflow verification](browser-app-workflow.md). Build web assets before the
Local Service. Use a temporary data directory for experiments; the author CLI
`dev` command uses a separate preview workspace and does not open personal chats.

### Workspace regression checks

Follow the [local study protocol](adr/0119-resume-work-and-measure-local-outcomes.md) for human-reviewed outcomes. With the rebuilt service, use `COVE_BROWSER_SCENARIO=long-history COVE_HISTORY_TURNS=50000 COVE_HISTORY_MEASURE_ONLY=1 node apps/web/e2e/acceptance.mjs` to measure cold opening, deep jumps, comparison controls and heap retention, then open and close the complete text transcript. The default 500-turn run exercises rich Full history.
