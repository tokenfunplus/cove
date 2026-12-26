# Cove

Cove is a local-first macOS AI chat application. It has no Cove account, cloud conversation store, or synchronization service.

## Language

**Launcher**:
The menu-bar application that owns the lifecycle of Cove's bundled local service and opens its authenticated chat surface.
_Avoid_: Desktop client, native chat app

**Local Service**:
The process on the user's Mac that owns Cove's local data, browser API, and Provider interactions.
_Avoid_: Cloud backend, remote service

**Chat Surface**:
The authenticated local web interface through which a user reads and manages conversations and starts Generations.
_Avoid_: WKWebView, embedded native view

The Chat Surface follows a familiar ChatGPT-like conversation workspace for layout and interaction, while Cove's Provider Snapshot remains visible in each assistant message header.

**Quick Panel**:
The Launcher-owned macOS window that hosts a compact Chat Surface for short tasks. It focuses the composer when opened and can open the current Conversation in the full Chat Surface.

**Provider Profile**:
A user-configured, non-secret description of a model provider connection, including its endpoint and transport metadata. It does not select a model; model targets belong to the Active Model Set.
_Avoid_: API key, provider account

**Preset Provider**:
A Provider Profile supplied by Cove with a fixed service identity and endpoint, such as NearAI; users configure its secret and select an available model but do not edit the preset's service endpoint.
_Avoid_: Built-in account, Secure Chat provider

**Provider Snapshot**:
The immutable record of the Provider Profile information actually used for one Generation.
_Avoid_: Current provider settings, live provider metadata

**Privacy Notice**:
The plain-language statement attached to a Provider Snapshot that tells the user where conversation content is sent and what Cove does and does not claim about transport, computation, or storage security.
_Avoid_: Security guarantee, Encryption promise

**Web Research**:

An opt-in, model-directed sequence of bounded search and public webpage tools within one Generation attempt. Search excerpts and retrieved pages are separate saved source types; citations navigate to saved sections.
_Avoid_: Verified internet facts, unlimited browsing

**Generation**:
One model's attempt to obtain an assistant response to a user message, with its own identifier, lifecycle state, and Provider Snapshot. A Generation belongs to one Generation Target.
_Avoid_: Message, stream

**Generation Batch**:
The durable record of one submitted user message, its idempotency key, and its ordered set of one to four Generation Targets. A Batch with more than one Target is a Model Comparison.
_Avoid_: Generation, merged response

**Generation Target**:
One selected Provider Profile and model within a Generation Batch. It owns an ordered series of Generation attempts, beginning with its initial attempt and extended only by a retry of that Target. Every attempt uses the Batch's Context Snapshot.
_Avoid_: Generation, provider default

**Selected Answer**:
The one completed Generation selected to represent a Generation Batch in later Provider context. A single-target Batch selects its completed answer automatically; a Model Comparison requires the user to select one answer. It may be changed until a later Batch captures it in a Context Snapshot.
_Avoid_: Best model, merged answer

**Context Snapshot**:
The immutable ordered references to Selected Answers that a Generation Batch supplied to its Providers. It does not change if the user later chooses a different answer for an earlier Batch.
_Avoid_: Live conversation history, Provider transcript

**Source Document**:
A text, code, or text-based PDF file, or an explicitly retrieved public webpage attached to a submitted user message. Cove retains its original bytes locally and sends its extracted text, or explicitly selected original sections from local retrieval, through the selected Provider transport.
_Avoid_: Provider upload, Knowledge base

**Screen Capture**:
A PNG image attached to Chat is sent as image input to supported models, including installed local vision models. For a screen capture, the Quick Panel imports its on-device OCR as editable user text alongside the image. See [screen captures](docs/adr/0078-import-screen-regions-into-quick-panel.md).

**Local Image Generation**:
An explicitly invoked on-device tool that turns a text description into a downloadable PNG. Its preview belongs to the open dialog. Installed Mini Apps can receive a user-approved generated PNG or a user-approved answer about a selected PNG through separate image permissions. Local vision chat uses image attachments within ordinary Generations. See [local image generation and vision](docs/adr/0080-add-local-image-generation-and-vision.md).

**Project**:
A local grouping of Conversations with shared Project Instructions, editable Project Background, and fixed Project Sources. Project membership controls future context selection, not access permissions in this single-user application. See [ADR-0045](docs/adr/0045-add-projects-and-independent-context-snapshots.md).
_Avoid_: Cloud workspace, tenant, Knowledge base

Projects are entered explicitly through the Projects directory. Global New chat creates an ungrouped Conversation; New chat inside a Project home opts into its shared context. See [project navigation](docs/adr/0046-keep-project-navigation-separate-from-chat.md).

**Project Instructions**:
User-authored guidance shared by Conversations in a Project. Each Generation Batch saves the exact instruction text and project revision it uses, separately from ordinary turn input and historical messages.
_Avoid_: Provider configuration, source instructions

**Project Background**:
A single user-edited reference text shared by Conversations in a Project. Each new Batch captures its current content as reference data. It is not automatically extracted from history, does not establish factual correctness, and is never promoted to system instructions.
_Avoid_: Automatic memory, verified fact, accumulated chat history

**Project Source**:
A file or webpage snapshot saved for reuse across Conversations in a Project, with explicit Always include or Search when needed use. Existing sources default to Always include. It retains the existing source identity, parser version and sections, with original bytes held in content-addressed storage. Each Batch captures the current Always include source metadata and text sections plus references to those original bytes. Search-only material enters a turn only through explicitly selected retrieval results.
_Avoid_: Live file reference, Knowledge base, automatically retrieved material

**Project Context Snapshot**:
A Batch-owned record of the exact rendered Project Instructions, Project Background and fixed source inputs, their rendering version, originating Project revision, and source identities. It is injected once for that Batch, outside historical turn replay, and reused by every Target and retry. Later project edits or source removal do not change it.
_Avoid_: Live project state, augmented user message, project history transcript

**Local Document Library**:
An explicitly populated local collection of original documents and versioned embedding indexes. A document can use OCR-extracted PDF pages and the user's chosen embedding model. Users select the documents to search and the result sections to attach to Chat. Deleting a library item does not remove copies already saved in Conversation History.
_Avoid_: Automatic history search, cloud knowledge base

**Attachment Snapshot**:
The immutable source identity, filename, parser version, and extracted line/page sections saved with a Generation Batch. Webpage snapshots also record source URLs, read time, and a separate original-content hash. Every Target and retry uses the same saved source input. A source citation navigates to a section; it does not establish factual correctness or cryptographic verification.
_Avoid_: Live file reference, Verified source

**Context-Skipped Batch**:
A Generation Batch the user explicitly chose not to represent in later Provider context. Its user message and every local result remain in Conversation History but are excluded from later Context Snapshots. The choice may change until a later Batch captures the disposition in its Context Snapshot.
_Avoid_: Deleted turn, failed turn

**Model Comparison**:
The Chat Surface action of sending one user message to several selected models concurrently and presenting each model's Generation as an independent answer for comparison.
_Avoid_: Multi-turn conversation, merged response

**Active Model Set**:
The one or more Provider Profile and model targets selected in the workspace for future Generations. A set of one produces a normal single-model answer; a larger set produces a Model Comparison.
_Avoid_: Request-supplied model list, provider default

**Debate Session**:
A locally saved continuous discussion with a fixed topic, two to four model seats and roles, versioned rules, bounded turns, and explicit running/paused/stopped controls. Chat owns scheduling in the Local Service; NearAI turns delegate encryption and verification to the open Chat Surface. A running session reserves the global active-work slot; ordinary Model Comparison context remains separate.
_Avoid_: Model Comparison, unlimited Generation, automatic consensus verdict

**Key Rotation**:
The deliberate replacement of a Provider Profile's secret with a newly validated secret, preserving the previous usable secret when validation of the replacement fails.
_Avoid_: Automatic renewal, password reset

**Conversation History**:
The locally retained ordered record of a conversation's user messages, completed assistant messages, Generations, and their Provider Snapshots.
_Avoid_: Cloud transcript, remote conversation

**Browser Conversation**

A Conversation created by pairing the Ask Cove browser extension or starting a new thread in it. History retains this type across renames, moves and archiving. Opening an ordinary chat in a web browser leaves it classified as Chat. See [ADR-0092](docs/adr/0092-identify-browser-conversations-in-history.md).

**Live Turn**:
The non-persistent, screen-local representation of a submitted user message and its Generation while the Chat Surface awaits or renders its result. It reconciles with Conversation History when the Local Service has authoritative state.
_Avoid_: Optimistic message, temporary message, streaming message

**Conversation Title**:
The user-visible local name of a Conversation, initially derived from its first user message and editable without contacting a Provider.
_Avoid_: AI-generated summary, Remote title

**Side Conversation**:
A separate locally saved conversation opened beside a source answer. Its first user message contains the chosen passage and question; it does not inherit the main conversation's history or change its Selected Answers.
_Avoid_: Hidden context, merged conversation

**Working Draft**:
An editable, window-local copy of a saved answer. Manual edits and explicitly applied model revisions do not modify the original answer, verification evidence, or Provider context. Downloading or explicitly saving a Canvas preserves a copy outside this window.
_Avoid_: Edited Generation, verified revision

**Canvas**:
An independently saved Working Draft in the personal or project library. The latest 12 explicit saves are retained. See [ADR 0105](docs/adr/0105-save-canvas-versions-and-explicit-memories.md).

**Memory**:
A named reference the user saves locally and can explicitly add to a draft. A project memory is available within its project. Saving a Memory changes no generation context.

**Generation Metrics**:
Observed per-attempt elapsed times and optional Provider-reported input/output token counts. Browser measurements include the private-inference verification path. Missing measurements are unavailable, not zero; costs calculated from user-supplied rates are estimates.
_Avoid_: Billing receipt, benchmark guarantee

**Unconfigured Provider**:
A Provider Profile whose non-secret settings remain available but whose Keychain secret is absent or has been deleted, so it cannot start a Generation.
_Avoid_: Deleted provider, Invalid provider

**Browser Session**:
The short-lived local authorization state created when the Launcher exchanges a one-time launch token for access to the Chat Surface.
_Avoid_: Secure Chat account, Cloud login

**Reasoning**:
Provider-declared intermediate text saved separately from the final assistant body. It collapses after streaming and stays out of later Selected Answer context. Older embedded tagged blocks have a presentation fallback; unmarked historical prose is not reclassified.
_Avoid_: Final answer, verification evidence

**Model Catalog Details**:
Optional Provider-advertised names, prices, context/output limits, and capabilities shown when selecting a model. Local brand icons identify model families; they do not establish transport or verification properties.
_Avoid_: Billing guarantee, enabled client feature

**Conversation Branch**:
A separate locally saved conversation created by editing a saved user turn. Its inherited history copies that turn's immutable Selected Answer context and source snapshots; the new prompt uses current generation settings. Deleting the source does not change the branch.
_Avoid_: Mutated original conversation, newly verified copied answer

**Conversation Branch**:
A separate locally saved conversation created by editing a saved user turn. Its inherited history copies that turn's immutable Selected Answer context and source snapshots; the new prompt uses current generation settings. Deleting the source does not remove the branch's copies.
_Avoid_: Edited original history, regenerated evidence

Local speech is a managed processing capability, separate from chat Providers. Six pinned speech bundles can be installed in Discover and configured in On this Mac > Speech. Chat resolves saved assistant text and completed Debate participant bodies for bounded, session-owned local WAV jobs; persistence owns speech preferences (schema 27), bundle files, and temporary audio. Debate read aloud is opt-in and follows new turns sequentially without controlling generation. See [ADR 0055](docs/adr/0055-add-managed-local-speech-and-answer-reading.md), [ADR 0056](docs/adr/0056-read-debate-turns-with-local-speech.md), and [Local speech](docs/local-speech.md).

**Mini App Package**:
A folder or ZIP-based `.coveapp` containing a manifest, HTML/CSS/JavaScript and
local resources. Application code owns its interface and rules; Cove owns
installation, permissions, instance SQL and model tasks. See
[ADR 0074](docs/adr/0074-run-app-owned-mini-app-interfaces.md) and the
[browser App author guide](docs/browser-app-authoring.md).

**Mini App Instance**:
A particular installed workspace on this Mac, with its own database and grants.
Updates back up that database, preserve the instance identity and invalidate old
pages. Conversation deletion does not remove App data.

**Reviewed Local Tool**:
One user-initiated operation on selected media or text. The user can
pass a result to another compatible tool. Mini Apps need an individual
grant and foreground review for every operation. See
[ADR 0110](docs/adr/0110-compose-reviewed-local-tools.md).

**Mini App Camera Session**:
An optional, foreground photo session for one installed App document.
On Mac, the user starts the disclosed sequence in Cove. The App receives the complete
set of still photos or no photos. Cove owns the preview and camera stream.
Optional portrait and background effects stay in the preview. Users can
adjust portrait strengths before starting a sequence. Spoken cues can use a device
voice or an installed local model with a separate speech grant.
On a paired phone, the user approves the copy for the current channel
and reviews one or three stills before sharing with the App. Both hosts
can preview a look while preserving the unfiltered frame. An optional
alignment reference overlays a previous exposure in the trusted live
preview. The host captures clean stills. Saving to the Mac
requires separate record editing permission.
See [Mac camera sessions](docs/adr/0109-capture-foreground-mini-app-photos.md),
[paired phone photos](docs/adr/0111-review-one-photo-on-a-paired-phone.md),
[camera looks](docs/adr/0112-preview-and-review-camera-looks.md),
and [camera alignment](docs/adr/0115-preview-a-camera-reference.md).

**Mini App photo library**:
JPEG and PNG originals held by one installed copy on the Mac. The App
keeps its references in SQLite. A paired page can read that copy's
photos and needs editing permission to add one. The user reviews each
file export separately. See [ADR 0113](docs/adr/0113-store-photos-in-installed-copies.md).

**App Workspace**:
A visible installed-copy interface in the right-hand Chat panel, at its own
instance address, or in Ask Cove's Chrome side panel. Composer `@` suggestions
open a workspace and a context review; opening alone
does not supply App data to a Provider. Packaged author guides and explicitly
selected records become immutable source snapshots. Optional App-owned inline
views can display those snapshots inside answers with data-changing RPCs
disabled. Explicit reference handoffs target the chat
that opened the panel. See [ADR 0076](docs/adr/0076-open-app-workspaces-beside-chat.md).

**App Suggestion**:
An optional action in the toolbar of the latest ordinary Chat answer. Cove matches the user's instruction to enabled panel descriptions or author-supplied examples on the device. A single match appears by name. When several Apps match, the lightbulb opens a chooser. Selecting an App opens that copy. A panel that declares text input can receive the single passage or answer named by the suggestion. The App owns the resulting interaction. See [App authoring](docs/browser-app-authoring.md#suggestions-in-chat).

Cove can build, test, and release App suggestions with zero Mini Apps installed. Chat omits the App action when the inventory is empty. Any compatible App can serve as an optional integration example.

**Mini App Action**:
An explicitly declared, manually selected function registered by application
code. It runs in a visible App frame. Chat displays only bounded text or selectable
reference items; the model does not automatically call it in this iteration.
