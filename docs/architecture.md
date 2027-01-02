# Architecture

The optional [phone access helper](adr/0095-scope-phone-access-to-one-channel.md) uses one WebRTC channel and a Launcher-approved grant. In [Local HTTPS mode](adr/0096-host-phone-pairing-on-the-mac.md), that helper serves only the embedded phone page and one ephemeral mailbox over a Wi-Fi-bound TLS listener. Desktop HTTP remains loopback-only.

Cove has three primary runtime components, optional native inference workers, and a shared TypeScript contract package.

```text
SwiftUI Launcher
  └─ owns a Go Local Service and opens a one-time launch URL
       ├─ serves embedded React assets and authenticated HTTP/SSE APIs
       ├─ stores local records in SQLite and Provider Keys in Keychain
       ├─ connects to OpenAI-compatible providers
       └─ transparently proxies NearAI requests
            ↑
React Chat Surface
  ├─ manages the workspace and live generation presentation
  ├─ runs in the full browser workspace and the Launcher's compact Quick Panel
  └─ performs supported NearAI encryption, attestation, and receipt verification
```

## Source map

| Path | Responsibility |
| --- | --- |
| `apps/macos/` | Launcher lifecycle, bundled process management, updates, menu-bar UI, Quick Panel |
| `apps/web/` | React Chat Surface, transport, exports, NearAI verification |
| `packages/api-contract/` | Wire schemas, generated response types, commands and fixtures |
| `services/local-service/internal/api/` | Session-authorized HTTP adapter and static serving |
| `services/local-service/internal/chat/` | Conversation and Generation Batch orchestration |
| `services/local-service/internal/workspace/` | Shared preference revisions and partial updates |
| `services/local-service/internal/studio/` | Search scope, ranking and final visibility |
| `services/local-service/internal/library/` | Saved material, recordings, visuals, related memories and usage queries |
| `services/local-service/internal/appruntime/` | Browser App execution, view lifetimes and permission checks |
| `services/local-service/internal/phone/` | Paired device sessions and scoped requests |
| `services/local-service/internal/modelexec/` | Cancellable access to the shared local inference runtime |
| `services/local-service/internal/documents/` | Bounded source parsing and prompt formatting owned by Chat |
| `services/local-service/internal/retrieval/` | Explicit document scope, embedding indexes, and original source selection |
| `services/local-service/internal/searchworker/` | Bounded request pipes and validation of worker rankings |
| `engines/cove-search/` | Rust tokenization, BM25 and reciprocal rank fusion for eligible local passages |
| `services/local-service/internal/localmodels/` | Pinned downloads and private native inference worker lifecycle |
| `services/local-service/internal/persistence/` | SQLite migrations, settings, and history |
| `services/local-service/internal/providerconfig/` | Provider validation and key rotation |
| `services/local-service/internal/provider/` | Provider adapters and fixed-destination evidence proxies |
| `services/local-service/internal/localsecurity/` | Launch tokens, sessions, origin checks, and CSRF |
| `services/local-service/internal/webassets/` | Embedded generated assets and setup fallback |

## Frontend boundaries

[Application service bindings](adr/0142-bind-application-services-and-check-wire-contracts.md) give each HTTP route group a typed dependency. The service tests check actual response bodies and events against the same schemas that generate TypeScript response types.

`App.tsx` mounts `pages/ChatPage.tsx`. The page composes the workspace shell, conversation surface, and overlays. Domain presentation lives in `components/chat`, `conversations`, `providers`, `settings`, and `verification`. `components/ui` contains generic controls.

The Quick Panel hosts a compact Chat Surface in AppKit. It uses the same session authorization, chat commands, attachment preparation, Generation lifecycle, and saved history as the browser workspace. The Launcher owns window behavior and opens the full workspace with an authenticated handoff. See [Quick Panel](adr/0059-add-the-macos-quick-panel.md).

Ask Cove in macOS Services sends selected plain text to the Launcher. The Launcher validates it and hands it off in memory to the trusted local Quick Panel page. The Chat Surface owns draft review and submission. See [selected text imports](adr/0061-import-macos-content-into-quick-panel-drafts.md).

The Launcher can also capture a user-selected screen area and recognize its text with Vision. The same Quick Panel import carries a PNG attachment and its editable text together. Chat validates the image, saves its original bytes with the turn, and supplies image input through compatible Provider transports. See [screen captures](adr/0078-import-screen-regions-into-quick-panel.md).

`api/client.ts` owns local HTTP/session adaptation and error decoding. Domain endpoint modules retain the shared contract types. `api/hooks` exposes TanStack Query queries and mutations, with scoped keys in `api/queryKeys.ts`. Mutations explicitly disable automatic retries. Conversation refreshes and generation batch reads use the same cache keys as mounted queries. The SSE adapter remains a stream rather than a cached query.

`api/queryClient.ts` keeps loopback queries and commands active when the browser reports no internet. Actual Local Service failures still use ordinary error handling; remote Providers and downloads require reachable destinations. See [offline loopback requests](adr/0049-keep-loopback-requests-active-without-internet.md).

[Local capability workflows](adr/0053-integrate-local-capabilities-into-chat-and-projects.md) connect the composer Tools menu, installed/discovery management, Project material use, and server-enforced local-only Generation admission. Project originals remain in their existing blob store; scoped vector indexes are separate.

Small-model discovery uses typed, bundled records in `lib/local-model-catalog-data.ts` and local filtering in `lib/local-model-catalog.ts`. Its integration labels are separate from actual installed state returned by the Local Service. Explore-only entries never register a runtime or tool. See [task-based model discovery](adr/0051-expand-small-model-discovery-by-task.md).

`hooks/workspace/use-chat-workspace.ts` composes UI state and focused domain controllers. [GenerationFlow](adr/0140-coordinate-generation-presentation.md) binds each operation to its Conversation, Batch and attempts. Command, streaming and browser inference hooks share that operation. A reconnect only observes existing work. Query data owns server records. Workspace UI state and the transient Live Turn remain separate from durable history. Session query data contains readiness only, while the CSRF proof stays in the HTTP client.

`lib/inference` isolates the browser SDK, protocol adapters, evidence conversion, and verifiers. `lib/chat` owns pure Live Turn and timeline projections. `messages` owns interface copy and `theme` owns system appearance resolution, skin selection, and semantic variables. Skin preferences and timeline bookmark references are browser-local presentation state; bookmark storage contains identifiers only, never message bodies or excerpts. Appearance continues to use the settings API.

Unit/component tests are colocated with their owning modules. `pages/ChatPage.interactions.test.tsx` covers the composed workspace, `test` contains synthetic fixtures, and `e2e` owns the production browser acceptance harness. Test modules and fixtures are outside the production import graph.

Assistant Markdown protects math delimiters before parsing emphasis and uses locally bundled KaTeX and fonts for presentation. The first complete, bounded expression loads the local typesetter and CSS. The source stays readable while loading or if loading fails. Formula source remains unchanged in storage, copying, and exports. See [local math rendering](adr/0036-render-local-math-in-assistant-markdown.md) for delimiter, fallback, and rendering limits.

`components/ui` owns editable shadcn/Radix primitives. Domain presentation uses these adapters for selects, checkboxes, sliders, radio cards, progress, disclosures, buttons, text fields, and file-picker triggers. Tailwind recipes in `styles` express domain presentation through semantic variables in `theme/tokens.css`. Component-specific CSS is avoided; CSS retains theme registration, base rules, and shared motion. See [presentation and skin decision](adr/0020-use-tailwind-recipes-and-shadcn-primitives.md).

Provider setup imports the same bundled defaults embedded by the HTTP Provider adapter for OpenRouter, OpenAI, MiniMax, TrustedRouter, Ollama, and LM Studio. They retain the compatible transport kind; loopback-only None authentication bypasses credentials, while NearAI retains its independent verified path. See [Provider setup presets](adr/0071-add-cloud-and-local-provider-setup-presets.md).

[Shared preferences](adr/0141-compare-workspace-settings-on-write.md) use a revision and field-level PATCH requests. On focus the window refreshes saved values and retains incomplete choices and dirty defaults. `internal/workspace` compares the revision in a persistence transaction during Chat admission.

Model selection preferences contain bounded browser-local identifiers and names; manual cost rates are also browser-local. Explicitly saved Debate rates are copied into the session for cumulative background budget estimates; see [Debate stage summaries and controls](adr/0041-add-debate-stage-summaries-and-run-controls.md). Model filter popovers and option menus use shared Radix primitives, including nested focus and Escape behavior in Provider settings. Conversation reading anchors and updated-answer counts remain transient presentation state. See [workspace experience and edited-prompt branches](adr/0035-improve-model-selection-reading-and-edited-prompt-branches.md).

See [frontend organization decision](adr/0019-separate-frontend-presentation-and-api-hooks.md) and the [refactor acceptance baseline](frontend-refactor.md).

`hooks/chat/use-answer-tools` uses a separate instance of the shared Generation controller for a separate side Conversation. The main workspace and answer tools coordinate active replies within the window and cancel them before navigation or data clearing. Working Drafts and undo history are window-local React state; only model revision requests/results enter ordinary SQLite history. `lib/chat/workbench` owns draft history, bounded line differences, and revision input construction. See [answer tools and Generation measurements](adr/0032-add-answer-tools-and-generation-measurements.md).

The chat header uses a neutral privacy label during paged reads. Opening the privacy dialog requests a complete snapshot before reporting conversation-wide verification. The timeline prepares saved previews once per history or blind-mode change, then overlays the Live Turn without mutating previous frames. Settings mounts a section on its first visit and retains its form until the dialog closes. Over-limit System Prompt drafts remain editable in that dialog and cannot be saved.

`components/ui/lazy-panel.tsx` shares in-flight imports and keeps loading feedback and retries inside the requested tool. The Quick Panel, settings, project tools, Debate, verification details and the answer workbench load on first use. Local models and Web Search settings have separate entry points inside Settings.

The workspace shows a compact switch for a healthy multi-model selection. Search controls mount on first use, when a single selection is visible, or when an unavailable target needs repair. The Quick Panel uses the same selection view with its controls in the Quick Panel bundle. Export helpers, response diagnostics, verification UI and interactive diagrams load with their respective actions. The dialog shells used on the initial screen share a small set of recipes independent of Settings.

### Drafts, history and live replies

Chat and Ask own separate in-memory drafts. The composer subscribes to text, and the conversation panel subscribes to just three states (empty, whitespace, or non-empty). Navigation, submission and App handoffs read the current value when invoked. The draft is not stored in the browser or in query data.

Each generation runtime owns a live stream store. Service and private inference append text and reasoning deltas in order, with at most one scheduled flush per animation frame. Phase changes, activity resets and settlement flush pending text first. The workspace subscribes to the lifecycle snapshot, including the first visible text. The active reply subscribes to its target, while the scroll observer and an open live timeline preview can read the full frame. Updates keep other targets referentially stable. Actions needing the latest partial answer read `liveStream.get()`. Private inference also maintains its complete response independently of UI scheduling.

The saved history index groups messages by question. A comparison, including stopped targets, occupies one turn. Paged reads use measured rows from TanStack Virtual with four turns of overscan. Complete legacy reads still enable virtualization from 60 turns. The latest turn, focused controls, selected text, and rows with unsaved work remain mounted. Stateful controls use `useRetainedTurn` to release a row when the edit is saved or discarded. `LiveMessages` presents the unsaved tail separately. The timeline, search and saved reading positions resolve identifiers against the prompt index or request the page around an assistant message or target. Once mounted, the measured block determines the scroll position. Full history restores natural document flow for browser Find, copying and screen readers.

The comparison switcher and next-turn controls share a viewing position per request. Changing the visible response is local. Only an explicit choice or skip updates the next turn. The shortcut is unavailable for hidden identities, incomplete or ineligible attempts, and frozen or pending choices. The Local Service remains authoritative.

## Conversation reads

[Studio search](adr/0134-index-studio-search.md) combines saved chat titles and turns with current Canvas and Memory items and [saved transcript passages](adr/0135-save-searchable-audio.md). Only the recording detail route returns audio for timeline playback. Studio coordinates a bounded Rust query plan, a scoped SQLite read, Rust BM25 ranking and a final visibility check. Persistence maintains external-content FTS5 indexes transactionally. The existing sidebar search keeps its literal matching and history filters.

Persistence reads a Conversation View in one SQLite read transaction. One statement retrieves ordered Batches and their project payloads. A second joins the Targets to their latest Generations. If a retry has displaced a Selected Answer, one additional query resolves earlier selections across the conversation. The active Batch comes from the same ordered result. Only records belonging to the requested turns are hydrated on paged reads. Batch ownership keeps a late retry with its original question.

`GET /api/conversations/{id}` retains the complete view used by exports. Chat requests `?turns=40&compact=1`. Valid page sizes are 1 through 100. On a partial read, `history_total` counts prompts and `history_index` contains only this page's prompt IDs, zero-based positions and titles of up to 72 characters. The initial page also includes `history_batch_count`. The UI stores a sparse turn list and draws at most 40 rail markers. The outline browses segments independently and jumps to an absolute turn number. Local bookmarks and decisions retain real IDs across page eviction.

Use at most one cursor. `start` selects a nonnegative, zero-based prompt ordinal for compact pages. `before` is an exclusive question ID in creation time and ID order. `around` resolves a message or Generation Target to its owning turn. The Local Service scopes all three to the requested conversation. The prompt index covers counts and ordinal seeks. Deep offsets can still walk index entries. A short history, an orphan prefix from a legacy import, or an active retry outside the page keeps all messages available. Legacy `?turns=40` still returns the entire title index on the initial partial read and omits it on subsequent pages.

Schema 37 maintains a derived attachment header array in the batch transaction and copies it with branches. Deleting the batch cascades to its headers. Compact reads of terminal batches omit formatted attachment input, extracted text and saved App results. Inclusive section ranges preserve gaps in retrieval results. Opening a citation or source, mounting an inline App record, or selecting an eligible App action requests just its snapshot via `GET /api/generation-batches/{id}/attachments/{document}/snapshot`. The authenticated endpoint disables response storage. SQLite extracts the selected JSON element by ordinal within the batch. The original-byte endpoint is separate. Active batches, generation, explicit reviews and full exports retain complete input.

Ordinary Markdown and streaming replies use the initial renderer. An eligible visual reply or a saved reference list dynamically imports the Markdown syntax tree parser. Both paths share one parser chunk. A loading or failed chunk leaves the ordinary reply and its inline citation links available. Math typesetting loads separately.

TanStack Query keeps the latest detail separate from older pages and the optional complete snapshot. The viewport retains two recently viewed blocks plus additional blocks for protected rows, preview and restoration. Unobserved pages are released. Full history, privacy review, prompt branches, context review and explicit card version review share a complete read while open. Closing Full history reuses the visible turns and returns to bounded paging. Exports read a separate complete snapshot, leaving the reading position and cache unchanged.

Retry and tool continuations use the saved Batch's submitted prompt when formatted input is absent. They can recover that prompt without reading the entire Conversation View. The immutable Context Snapshot continues to determine which earlier turns enter Provider input.

## Generation lifecycle

A submitted message creates one durable Generation Batch with one to four Targets and a `client_request_id`. Repeating the request is idempotent. Targets run concurrently, with at most one active Batch per Conversation. Commands create or control work. A separate SSE stream reports events. Persisted state is authoritative.

Chat tracks ordinary workers and browser watchdogs by Conversation. A phone lease protects its thread, and pinned phone and extension requests can run independently of the desktop model selection. Each App instance owns its active task and any pending result. Sidebar pagination goes through Chat to persistence. See [scoped model execution](adr/0126-scope-model-execution-to-shared-resources.md).

Every attempt captures its Provider Snapshot and generation configuration. Completed assistant text becomes Conversation History; failed and stopped attempts retain diagnostics without persisting incomplete assistant content. [Delayed saves](adr/0138-recover-generation-results.md) release the model, retain the result and retry persistence. A terminal SSE event follows durable settlement. Startup replays private pending results before marking the remaining interrupted attempts as failed.

Completed attempts may also retain observed Generation Metrics. Chat measures ordinary stream timing and preserves Provider-reported usage; private inference reports browser observations through its existing settlement command. Metrics are additive optional API data. Historical or missing measurements remain unavailable, and user-supplied pricing is a browser-local display preference.

Provider-declared reasoning uses a separate stream/Message field and is excluded from later Selected Answer context. The frontend folds it at the end of streaming without modifying raw verification entities. Legacy explicitly tagged blocks retain a presentation fallback. See [structured reasoning](adr/0033-separate-provider-reasoning-from-answer-text.md). Provider adapters also normalize optional catalog details for model selection; locally bundled brand icons remain presentation only. See [model catalog presentation](adr/0034-show-provider-model-catalog-details-and-local-brand-icons.md).

File chat saves original bytes, extracted source sections, and the augmented user input atomically with the Batch. `internal/documents` owns parsing and text formatting under Chat; persistence owns immutable snapshots and original downloads. Chat parses submitted files outside the shared admission locks and rechecks request identity, selection, policy and prepared sources before committing. The runnable service isolates PDF decoding in a bounded child process without initializing credentials or storage. Browser inference reads the same saved `input_content` used by ordinary Providers. Selected prior turns include that augmented input in later Context Snapshots. Draft previews remain local and ephemeral. See [source document snapshots](adr/0025-snapshot-local-source-documents-for-file-chat.md) for limits, context inspection, and citation semantics.

Local search uses the same PDF extraction path. Refreshing an older PDF index uses its stored original and saves its extracted pages alongside the new vectors. Project indexes store a separately refreshed search snapshot with a reference to the existing Project original. See [PDF extraction and local search review](adr/0062-improve-pdf-extraction-and-local-search-review.md).

Chat expires abandoned browser Generations after the inference timeout plus settlement grace. Slow SSE subscribers are disconnected without blocking Provider workers and can reconnect to reconcile persisted results. See [bounded lifetimes and event delivery](adr/0022-bound-browser-generation-lifetimes.md).

Single-model turns select their completed answers automatically. Comparisons require the user to select one answer or skip the turn for later context. Later batches capture immutable Context Snapshots using [shared conversation prefixes](adr/0139-share-immutable-context-prefixes.md). Unselected answers remain local. Retries preserve original context, model targets, and any Private TEE requirement. The Chat Surface sends the selected target identities and its Private TEE requirements with a new turn. Chat checks them against one current catalog per Provider before saving the turn.

Editing and resending a terminal user turn uses the existing submission command with `edit_of_batch_id`. Chat validates its source and selected active targets; persistence atomically copies the immutable context prefix and saved attachments into an independent Conversation before creating its new Batch. The returned Conversation ID owns ordinary streaming and browser inference. Source deletion cannot mutate the copy. See [edited-prompt branches](adr/0035-improve-model-selection-reading-and-edited-prompt-branches.md).

Public webpage reading uses `internal/websources` through Chat before Generation admission. Session-bound prepared sources become ordinary saved source snapshots on submission, sharing immutable context, branching, and NearAI input construction. See [webpage source snapshots](adr/0042-add-public-webpage-source-snapshots.md).

Automatic research uses `internal/websearch` for fixed-destination search connections and Chat for native tool orchestration. Schema 22 saves attempt policy, traces, and original evidence independently of mutable settings. Browser NearAI inference verifies intermediate tool responses before executing commands. See [model-directed research](adr/0044-add-opt-in-model-directed-web-research.md).

## Project background reuse

Schema 23 stores Projects, current instructions/background and fixed sources in persistence. Chat assembles project input independently of replayable `input_content`: saved instructions augment each attempt's base System Prompt, and a saved reference prefix is concatenated with the final user input at execution time. Ordinary and NearAI requests share the Batch snapshot. Normalized references retain content-addressed original-byte blobs until the last owner is deleted; branches copy text snapshots and add blob references. Project-aware context previews expose revisions and character breakdowns. See [project background reuse](adr/0045-add-projects-and-independent-context-snapshots.md).

## Managed local inference and document retrieval

`internal/downloadnetwork` owns model-download routing and bounded source checks; persistence owns its private machine preference file. HTTP handlers adapt authenticated settings requests. Download clients capture the configured mode per installation; native worker traffic remains direct. See [download proxy settings](adr/0060-configure-model-download-proxies-in-settings.md).

`internal/localmodels` owns verified downloads and authenticated native worker lifecycles; workers have no browser sessions, Provider Keys, or persistence responsibilities. The managed local Provider uses ordinary Chat Generations and immutable model-artifact provenance. `internal/modelexec` schedules access to the shared managed inference runtime. Local streams retain their lease until close. Other local requests can cancel while waiting. Cloud and browser inference bypass the lease. Idle workers unload.

Installed chat artifacts share the managed Provider but retain independent model targets, workers, and saved artifact revisions/hashes. Model selection, local-only admission, and removal honor the chosen target. Qwen3 Abliterated runs its embedded template in non-thinking mode. See [multiple local chat targets](adr/0054-add-qwen3-abliterated-local-chat.md).

The registry also includes Qwen2.5 1.5B Instruct, Qwen2.5 Coder 1.5B Instruct, and text-only Gemma 3 1B IT, each as a pinned Q4_K_M artifact. Qwen3.5 2B and 4B, LFM2 2.6B, Ministral 3 3B Instruct, Gemma 3 4B IT, Phi-4 Mini Instruct and SmolLM3 3B use the same text-only path. See [additional managed chat models](adr/0069-add-qwen15b-and-gemma-local-chat.md).

The registry controls which chat templates run with thinking disabled, including Qwen3.5, SmolLM3 and the abliterated Qwen variants. Discover filters cover downloads through 6 GB. Single GGUFs share the 8 GiB limit for direct, pinned files. See [larger abliterated chat models](adr/0125-add-larger-abliterated-chat-models.md).

Managed vision chat verifies and loads a matched model/projector pair with the existing llama.cpp worker. The image generator uses a separate one-shot diffusion worker on the same inference lease. Its prompt and PNG travel over process pipes, and the browser owns the temporary preview. See [local image generation and vision](adr/0080-add-local-image-generation-and-vision.md).

Chat exposes explicit library import, search, source selection, and deletion operations. `internal/retrieval` indexes only selected documents with versioned embeddings and resolves hits back to original source sections. Persistence owns library originals, vectors, and weight files. Selected results enter the existing immutable source-snapshot and citation path; library deletion does not mutate saved history. See [managed local inference and retrieval](adr/0048-add-managed-local-inference-and-document-retrieval.md).

[Hybrid search](adr/0133-add-local-hybrid-document-search.md) passes only the query and eligible passage text to a short-lived Rust worker. Go applies the validated order before optional model reranking and resolves source sections through the original store.

[Approximate search](adr/0136-add-approximate-vector-search.md) uses the same worker for per-document INT8 HNSW graphs. Persistence owns the graph caches and original vectors. Chat limits access to the selected library or Project scope. Retrieval reuses unchanged passage embeddings and refines candidate scores from full-precision vectors.

The authenticated local file tools run one-shot transcription, OCR and foreground extraction workers. Chat owns the requests and OCR source preparation. Library search uses a selected embedding model and its index hash. Scanned PDF originals and their recognized pages follow the ordinary library snapshot path. See [offline file processing and multilingual retrieval](adr/0081-add-offline-file-processing-and-multilingual-retrieval.md).

[Schema compatibility](adr/0052-combine-projects-and-local-model-storage-migrations.md) preserves both mainline Project databases and earlier local-model preview data. Model removal shares Generation admission, and library clearing serializes with parsing and indexing. Browser dialog cancellation rejects late source responses, while clearing removes library cache entries. See [local lifecycle consistency](adr/0050-serialize-local-model-and-document-lifecycle-changes.md).

## Continuous debates


`internal/chat/debate_summary.go` schedules bounded, cited stage analyses through the same service/browser turn lifecycle. `debate_controls.go` owns cumulative estimate policy, budget admission, and persistent pacing; persistence aggregates usage independently of transcript pagination. Generated analyses remain separate from participant context.

History presentation owns browser-local activity/type filter choices and applies them to the full conversation list. Filtered message search crosses the existing Chat facade and applies its scope in persistence before the fifty-result cap. Conversation read models carry optional Debate state/round metadata, with lightweight local reconciliation and no Provider calls. See [history filters and Debate metadata](adr/0039-filter-history-and-show-debate-activity.md).

`internal/chat/debate.go` owns the continuous Debate Session scheduler, independent blind openings, bounded context, and pause/resume/stop. One running or pausing Debate can coexist with ordinary Chat and App tasks. `internal/persistence/debate.go` owns schema 21 records, immutable turn requests, atomic round changes, pagination, and restart recovery. The API adapts commands, reads, and coalesced SSE notifications. `components/debate` and the Debate API hooks present the workspace without scheduling Provider calls in the browser.

Debate turns stay outside ordinary Selected Answer context. Service-driven models continue with the browser closed. For NearAI, Chat schedules an exclusively claimed browser turn and waits for its existing encrypted/verified inference transport; no fallback runs it through the ordinary HTTP adapter. The browser executes only scheduled requests, and pagination does not change its current request. Loss of the browser expires the turn and pauses the session. See [continuous Debate Sessions](adr/0037-add-service-owned-continuous-debate-sessions.md) and [NearAI debate execution](adr/0038-support-browser-verified-nearai-debate-turns.md) for limits, checkpoints, exports, and compatibility.

## Private inference boundary

The browser performs NearAI cryptography because it owns plaintext before encryption and after decryption. The Local Service retains Provider Keys and proxies protocol bodies without transforming ciphertext. Browser completion commands persist results and evidence through Chat.

Browser inference reads `GET /api/generation-batches/{id}/context` through the Generation Query hook. Chat returns the existing immutable context, shared by every target/retry in that Batch; the browser excludes visible unselected or skipped history. See [ADR-0021](adr/0021-read-authoritative-context-for-browser-inference.md).

Saved verification records report browser checks; SQLite does not independently revalidate the full proof. See [privacy.md](privacy.md) for trust boundaries.

`lib/verification/viewer.ts` projects saved records into bounded display reports and owns the origin-checked NearAI iframe connection. Verification components retain local details and retry controls. The remote viewer does not own inference or persisted verification state. See [ADR-0023](adr/0023-embed-nearai-verification-reports.md).

## Invariants

- Stop affected Generations and wait for termination before deleting history.
- Keep secrets out of API read models, exports, and Provider Snapshots.
- Accept custom cleartext HTTP only for loopback destinations.
- Require loopback, origin, session, and CSRF checks on protected routes.
- Keep provider identity, execution claims, and transport security distinct.
- Keep interface language independent of user-content language.

See [CONTEXT.md](../CONTEXT.md) for vocabulary and [architecture decisions](adr/) for rationale.

Conversation API responses intern saved project payloads in a per-response dictionary; API adaptation restores shared immutable references before query data reaches domain presentation. Project-aware context reads use their own generation query key.

HTTP adapts authenticated speech settings, key, voice, reading, preview, status, stop and WAV requests. Chat resolves saved assistant answers and completed Debate turns and enforces local-only restrictions. The speech manager selects local workers or a confirmed cloud provider and coordinates playback jobs and cancellation. The [paired Ask Cove panel](adr/0131-confirm-cloud-reading-in-ask-cove.md) requests cloud speech only after a separate confirmation for each reading. Only desktop answer and selection readings can use [remembered approval for the selected provider](adr/0129-remember-cloud-answer-approval.md). Local workers run over private pipes with sanitized environments. Cloud clients use independent Secret Store accounts and [system proxy routing](adr/0128-use-system-proxies-for-cloud-speech.md). Chat resolves live automatic ranges from the active Generation. The speech manager owns projection, consent checks, reusable passages and usage counters. Persistence owns verified bundles, speech preferences and temporary job files. The browser coordinates the playback timeline and [local audio export](adr/0130-stream-and-reuse-desktop-speech.md). See [ADR 0055](adr/0055-add-managed-local-speech-and-answer-reading.md), [Debate read aloud](adr/0056-read-debate-turns-with-local-speech.md) and [ADR 0127](adr/0127-offer-opt-in-cloud-speech.md).

## Mini Apps

Browser Apps own HTML/CSS/JavaScript. `internal/appruntime` coordinates installation
and capability admission; HTTP handlers adapt requests. Persistence owns private
package files, instance SQLite databases and pre-update backups. Chat owns model
lifecycles and credentials. A trusted container scopes frame navigation to one
release; the App document has its own CSP sandbox and an opaque origin.
Manual Chat actions run in the visible frame, returning bounded text/items.
`internal/persistence` keeps original photos beside each copy's database.
`internal/appruntime` gates media requests on the current generation and
phone grants. Trusted Mac and phone pages review file exports. See
[Mini App photo libraries](adr/0113-store-photos-in-installed-copies.md).

`cove-apps` owns first-party browser App sources, scenarios, release and media
metadata, immutable package identities and its publication index. Generated
`.coveapp` packages use immutable paths in a private Blob store, while
storefront images use a public Blob store. CoveWeb commits a verified metadata
snapshot from `cove-apps` for public discovery and details. Its stable download
route requires website sign-in before issuing short-lived access to a private
package; it does not own new package bytes. Cove imports folders/packages and
opens local copies. My apps can check a common public metadata feed for
compatible updates. The Local Service compares versions locally. See
[ADR 0089](adr/0089-check-browser-app-updates-from-my-apps.md).
The browser runtime has no remote catalog installation contract. Previous
declarative routes are retired in the normal service; legacy source fixtures
remain during cleanup. See [ADR 0074](adr/0074-run-app-owned-mini-app-interfaces.md),
[ADR 0081](adr/0081-centralize-browser-app-releases-in-cove-apps.md),
[ADR 0082](adr/0082-publish-browser-app-artifacts-to-blob.md), and the
[browser author guide](browser-app-authoring.md).

Installed copies also open beside Chat through a shared, resizable App workspace.
Composer mentions discover copies; only explicitly attached reference text enters
the ordinary Generation input. Panel handoffs bind the opening conversation and
reject busy or changed destinations. Standalone copies have stable instance URLs;
new tabs use independent one-time session handoffs. See
[ADR 0076](adr/0076-open-app-workspaces-beside-chat.md).

Ask Cove also opens installed copies in Chrome's side panel through a
pairing-scoped view of the same sandbox and database. See
[ADR 0085](adr/0085-open-mini-apps-in-the-chrome-side-panel.md).

Foreground App host tools use the same instance-bound RPC bridge. Go admits
current enabled copies and grants. The trusted browser host owns confirmation,
text and audio file selection/download and speech playback. For managed Japanese speech,
Chat owns the model job and returns its temporary WAV to the trusted host.
App frames receive playback state and can request a saved automatic reading
approval for the installed copy. Closing or replacing the view stops its audio.
Turning automatic reading off, disabling the copy, removing its speech grant,
restoring its database, or recovering a previous release clears the approval. See
[ADR 0079](adr/0079-add-user-mediated-app-host-tools.md).
