# Changelog

## Unreleased

### Added

- Add the AI API (aiapi.network) Provider preset (`https://api.aiapi.network/v1`, Bearer key).

## 0.1.0-beta.32 - 2027-01-01

### Before upgrading

- [Back up each data directory](docs/releases/0.1.0-beta.32.md#before-upgrading). Beta 32 upgrades the database from schema 38 to 41. Beta 31 and earlier cannot open the upgraded database. To go back, restore a compatible backup.

### Added

- Open **Search** in the sidebar to find chats, saved answers, memories, canvases and saved transcripts in English, Chinese and Japanese. Preview a result or jump to the matching passage.
- Search documents and Project materials by meaning or combine keywords with semantic ranking. Optional approximate search can speed up larger indexes, but it can miss matches.
- Install Mili TTS in **Discover** to read Chinese and English text aloud locally.
- Choose the chat interface language and optionally enable model predictions for follow-up questions.
- Pair a trusted native app in **Settings → General → Desktop apps** to use local text generation while Cove is running. Revoke access from the same screen.

### Fixed

- Restored message copying and added a prompt to reopen Cove when the browser session expires.

## 0.1.0-beta.31 - 2026-12-29

### Before upgrading

- Beta 31 keeps schema 38 from Betas 29 and 30. [Back up each data directory](docs/releases/0.1.0-beta.31.md#before-upgrading) and leave space for a local backup on first launch. Beta 28 and earlier cannot read schema 38.

### Added

- Choose Fish Audio, ElevenLabs or AnyToSpeech in **Settings → Speech**. Local reading remains the default. Set voices by language, save presets for Chat and assign voices to Debate seats. Automatic cloud reading requires separate approval.
- Stream speech, replay recent passages locally, seek by sentence or time and export WAV, MP3 or M4A. Check connections and session usage in Settings.
- In Ask Cove 0.15.0 for Chrome, read selections, answers, articles and PDF text with a voice configured on the Mac. The panel asks before each cloud reading. The toolbar speaker stays local.
- Install or update Cove Intent for local draft suggestions in nine languages.
- Filter **Discover** by Mac memory independently of download size. Discover shows downloads up to 6 GB by default. Search for `Abliterated` to find four new experimental offline chat models from 2.50 to 5.63 GB.

### Changed

- Run separate chats, a Debate and tasks in different Mini App copies at the same time. Requests using Cove's managed local inference runtime take turns on the Mac.
- Press Command-K or Control-K in Settings to find a section. Compact navigation keeps sections accessible on narrow screens.
- Cloud speech follows macOS system proxies. Fish Audio key checks work without voice library access. Replacing or removing a key resets its speech approvals.
- Standard and Local HTTPS phone pairing share a versioned runtime with reviewed MP4 and WebM exports. Mini Apps can check each format with `cove.media.supportsExport` in SDK 1.26.

### Fixed

- Saving desktop volume or starting another reading no longer interrupts a paid Ask Cove passage. A temporary Keychain error preserves the panel's voice choice.
- Retry a failed local model status check without leaving Settings. Larger model downloads now support individual GGUF files over 2 GiB.

## 0.1.0-beta.30 - 2026-12-26

### Before upgrading

- Beta 30 uses Beta 29's database format (schema 38). [Back up each data directory](docs/releases/0.1.0-beta.30.md#before-upgrading) and leave room for an automatic local backup on first launch. Beta 28 and earlier cannot open schema 38.

### Added

- Back up and restore local work from the Mac menu bar. Resume chats, drafts and canvases from **Studio → Recent work**.
- Try Cove without a model, connect to a local llama.cpp server or restrict new Project chat requests to managed models with **Local chat only**.
- With a compatible Ask Cove extension, continue a conversation on Mac, save selected text as a memory or prepare a task draft. Compatible Mini Apps can ask you to share, move or return reviewed Chrome tabs.
- Mini App SDK 1.25 includes reviewed audio import, WAV export, a speech bitcrusher and optional tab controls. Use a reference image to align a camera shot.

### Changed

- Choose which reply to use as context separately from the models that receive the next message. Sync scrolling across replies and adjust answer size.
- Select optional access together when installing or updating a Mini App. **Allow All** during phone pairing includes every available permission, including record deletion. Review individual checks before approval.

### Fixed

- Keep native Mac file selection and saves open through review. Preserve transcript spacing and reject stale approvals for live Mini App edits.

## 0.1.0-beta.29 - 2026-12-24

### Before upgrading

- [Back up all data directories](docs/releases/0.1.0-beta.29.md#before-upgrading) before first launch. Schema 38 requires a restored backup to return to Beta 28 or earlier.

### Added

- Choose from seven new offline text models in **On this Mac → Discover**. Qwen3.5 2B and 4B, LFM2 2.6B, Ministral 3 3B Instruct, Gemma 3 4B IT, Phi-4 Mini Instruct and SmolLM3 3B each download about 2 GB.
- Install Cove Intent from **Settings → On this Mac** to see optional draft suggestions for tools, skills, installed Mini Apps and saved memories.
- Review local tasks, save reusable skills, search related chats and prepare fields for compatible Mini Apps in Chat and Quick Panel.
- Manage shared memories in Studio or Tasks. Clearing chat history also removes chat-only memories and local suggestion examples.
- Review an MP4 or WebM export up to 32 MiB from a Mini App on Mac or a phone paired through Local HTTPS. Standard pairing does not yet support video export.

### Changed

- Refreshed Chat, Workbench, Debate, Studio and Projects. The model picker and Compare / Arena have updated layouts and keyboard navigation.
- Updated the NEAR AI inference SDK to 0.5.0.

### Fixed

- Protect unsent drafts when starting a debate and keep Workbench tied to the selected chat.
- Keep Arena votes attached to the answer attempt that received them.

## 0.1.0-beta.28 - 2026-12-21

### Before upgrading

- Beta 28 keeps Beta 27's database format (schema 37). If upgrading from Beta 26 or earlier, [back up each data directory](docs/releases/0.1.0-beta.28.md#before-upgrading) before first launch.

### Added

- Run ten optional local tools for documents, photos, audio and passage ranking. Preview a PDF page before processing and pass reviewed results between compatible tools.
- Review one photo or a three-photo burst on a paired phone. Preview camera adjustments on Mac and phone. Apps receive the full, unfiltered photos.
- Store JPEG and PNG photos separately for each installed Mini App and approve exports by file. Export photos before deleting a copy. Mini App database backups exclude photos.
- Use SDK 1.23 and the Local Studio example to request local tools with separate approval to run and share each result.

### Fixed

- Prevent overlapping phone prompts and recheck the active pairing before confirmation. Distinguish an interrupted system share from cancellation.

## 0.1.0-beta.27 - 2026-12-20

### Before upgrading

- [Back up each data directory](docs/releases/0.1.0-beta.27.md#before-upgrading) with Cove and all Local Services stopped. First launch upgrades schema 36 to 37. Beta 26 and earlier cannot open the upgraded database.

### Added

- Review a Mini App's request for up to four still photos. Choose optional local voice cues and portrait effects. The App receives original photos including the real background.
- Share a reviewed table or start a foreground browser session with a compatible Ask Cove extension and Mini App. The author kit ships SDK 1.22.
- Review archive cleanup and export workspaces with progress and cancellation. On macOS, you can opt into an encrypted data volume for the main and Mini App databases.

### Changed

- Load long conversations and sidebar history in sections. Reuse completed Markdown while answers stream.
- Paired phone copies start read-only. Grant edits and deletions separately. Review web access for each turn and enforce local-only chat in projects.

### Fixed

- Keep camera sessions tied to the active window and discard interrupted sequences. Respect saved speech volume and current grants when switching voices.
- Prevent older requests from replacing newer conversation details and preserve project approval deadlines during review.

## 0.1.0-beta.26 - 2026-12-18

### Before upgrading

- Quit Cove and run `make stop-local` in every checkout where you used `make start-local`. Confirm all Local Services have exited, then [back up every data directory](docs/releases/0.1.0-beta.26.md#before-upgrading) before first launch. Beta 26 upgrades the local database from schema 34 to 36. Beta 25 and earlier cannot open the upgraded database.

### Added

- Open Studio with Command-K to search chats, save and restore canvas versions, reuse memories in drafts, compare answers without model names, or start a temporary local chat.
- Adjust sliders, explore charts and compare up to three pinned scenarios in supported visual replies. Review revisions in a living card, open an immersive view, or save a separate Mini App on this Mac. Markdown remains available.
- Review and compact context, compare branches, queue a follow-up or redirect an answer in progress. Inspect local usage and estimated costs in Studio.
- Approve photo recognition, image text extraction and audio transcription separately for each paired Mini App. Compatible Apps can request a reviewed transfer from iOS Shortcuts.
- SDK 1.18 adds phone connection state, reviewed transfers and a database change token. Compatible Mini Apps can prepare an empty database at installation.

### Changed

- An approved phone connection can recover from an interruption of up to five minutes. A returning Local HTTPS tab can request a fresh invitation with a new approval.
- Updated web, testing and Go dependencies, including the SQLite driver and its matching libc. Group CodeQL components in future dependency updates.

### Fixed

- Prevent stale windows from overwriting saved visual values or deleting updated canvases and memories. Preserve unsent follow-ups when switching card versions.
- Keep skipped turns and isolated Mini App prompts out of immersive chat history. Stop interrupted phone operations from replaying writes automatically.
- `make stop-local` now waits for the Local Service to exit. If shutdown times out, the command reports an error and keeps the service state for a retry.

## 0.1.0-beta.25 - 2026-12-15

### Added

- Pair a phone from the Mac menu bar on the same Wi-Fi network. Scan a QR code, compare six digits and approve a new local chat or selected Mini App copies. Choose Standard or Local HTTPS for setup.
- Read streaming Markdown replies, use Mini Apps in full screen and save changes to the selected copy on the Mac. Approve local text generation and speech separately for each copy.
- Explore illustrated choices and editable schedules in Chat, highlight answers and quotes in the current browser, and adjust reading preferences.
- Continue from a Mini App card in the panel with a saved selection or temporary draft. SDK 1.15 adds context review, adaptive card height and draft transfer.

### Fixed

- Reject outdated Mini App update approvals and release pending previews when their review closes.
- Prevent a delivered Mini App selection from being replayed during a refresh. Keep panel drafts tied to their intended destination.
- Preserve drafts and Markdown when switching Chat views, and prevent stale tabs from restoring highlights for deleted conversations.

## 0.1.0-beta.24 - 2026-12-13

### Added

- Use Ask Cove 0.4.0 or later for browser reading tools, PDF annotations, image text extraction, on-device vision chat, writing help, dictation and speech. Save complete articles with Reading Inbox 3.3.0 or later.
- Start separate browser chats and optionally reconnect on the same port for up to 12 hours.

- Filter History by Browser to find conversations created in the Ask Cove extension. Collapse groups, see counts by type and clear search while keeping your draft.
- Local database schema 34 records conversation types. Back up the Cove data directory before upgrading if you may return to beta 23.

### Changed

- Switch between grid and list views in My apps, pin apps directly and search within groups. The browser remembers the layout.
- Find settings by name or task. Jump directly to Chrome pairing, the System Prompt or network preferences. All six sections fit on narrow screens.
- Start with a managed offline model, cloud account or local server. Choose a writing, document or comparison task from a new chat.
- Search models across connections, restore saved comparisons, and review which reply enters context separately from where the next question goes.
- Keep editing during a catalog failure, refresh missing models, or explicitly switch to an available local model. Review recipients and web search before sending.
- Use task groups in Chat and draft shortcuts in the Quick Panel. Check generation activity, downloads and setup options from the Mac menu bar.

## 0.1.0-beta.23 - 2026-12-13

### Added

- Watch and stop model downloads from the macOS menu bar. Start a screen-area capture with an optional global shortcut, ask about a Finder file, or record and transcribe a voice note into a Quick Panel draft.
- Open a `.coveapp` file in the installation review or inspect its declared metadata in Finder Quick Look. Send UTF-8 terminal output to a draft with the bundled `cove draft` command.
- Import a photo from the system photo picker for Chat, local OCR, or local background removal.
- Open an installed Mini App in its own macOS window. Locate a label in a screenshot and, on macOS 26 or later, edit and save a recognized table as CSV.
- Save and revisit browser highlights in a compatible Reading Inbox copy using Ask Cove for Chrome. Highlights can include notes, source locations, and YouTube timestamps.
- Send selected webpage text to a compatible Mini App from Ask Cove for Chrome 0.5.0. Review the excerpt, choose an installed copy, and optionally include the page link. Mini App authors can declare `cove.browser-selection/1` and acknowledge a saved excerpt through the SDK.
- Get suggestions for installed Mini Apps after a Chat answer. Open the suggested app or share the described text with a compatible app panel.

### Changed

- Browse installed Mini Apps in a compact library with search, pins, recent apps, groups, and custom ordering. Open a card in a Mac window or beside Chat, or drag a `.coveapp` file into the library for review.
- Check for compatible Mini App releases, see pending work and approvals, and manage storage, backups, and restores from the library.

### Fixed

- Reject database restores and version recovery requests if the database generation or app release changed after the user reviewed the operation.
- Show unsaved AI results and pending approvals in the Mini App library, and keep search and filters when returning from an app.

## 0.1.0-beta.22 - 2026-12-09

### Added

- Pair Ask Cove for Chrome with the Cove Local Service using a one-time code in Settings. Send selected webpage text to an installed on-device chat model and choose the model from the Chrome side panel.
- Open enabled Mini Apps in the Chrome side panel. Use their existing local databases and supported tools, or open the same copy in Cove.

### Fixed

- Continue an Ask Cove conversation after a stopped or failed turn while keeping completed answers in context.
- Report a Mini App task's saved result consistently when its status is read during settlement.

## 0.1.0-beta.21 - 2026-12-06

### Added

- Let Mini Apps generate text with a Cove-managed on-device model through `cove.ai.generateLocal()`. Apps use the existing text generation permission and can check whether the host supports the method.
- Let Mini Apps narrate in English, Chinese, or Japanese with a compatible local speech model and voice, a queue of passages, and optional calm audio processing.
- Report the managed speech output level and active model and voice to Mini Apps for playback visuals and controls.
- Play MP3s bundled in a Mini App, including offline music for apps such as Tide.

### Changed

- Organize the Chat composer’s Tools menu into compact groups, with dedicated icons for transcription, OCR, background removal, and project document search.

## 0.1.0-beta.20 - 2026-12-06

### Added

- Let foreground Mini Apps record and transcribe speech on this Mac with in-app Record and Stop controls. During a live call, Cove detects when you finish speaking and the App requests the next recording turn after the reply.
- Remember automatic reading approval for each installed Mini App. Turning automatic reading off in the App revokes its approval.
- Generate 128 × 128 pixel art with Pixel Party XL on macOS 15 or later. Mini Apps can request a specific installed pixel model and reuse its approval for that installed copy.
- Expose recording, call controls, and model choices in Mini App SDK 1.12.

### Fixed

- Use Cove's Network settings when reading reviewed HTTPS Wikipedia articles. Redirects outside the reviewed article route report the reason they were blocked.
- Release the microphone when you stop while the browser is still requesting permission. Short startup noises no longer trigger a turn in the call detector.
- Reject an in-flight pixel result if the App's database or model approval changes during generation.

## 0.1.0-beta.19 - 2026-12-05

### Added

- Review local image thumbnails on selected Mini App records. Saved references can show and compare two labeled image previews from the submitted snapshot.
- SDK 1.8 exposes the thumbnail and named preview limits to Mini App authors, with examples for adding visual records to Chat.

### Fixed

- Apply the saved appearance when opening a standalone Mini App.
- Keep edits to the Tiny Notes starter draft during an overlapping save and avoid duplicate notes when retrying a save.

## 0.1.0-beta.18 - 2026-12-04

### Added

- Generate transparent pixel sprites locally with mini-pixel-art M-P1 (16 × 16), UbaNova-32 or Pixel32 Bilingual (32 × 32).
- Transcribe audio, extract text from images and PDFs, remove image backgrounds, and index multilingual documents with optional local models.
- Install Whisper Tiny INT8, Whisper Base INT8, Whisper Medium Q5_0, or SenseVoice Small in Discover. Choose a model in **Transcribe audio** for recordings and microphone input.
- Configure separate text models, speech models and voices for named Mini App roles. Foreground Apps can also request local file processing and read public webpages with user approval.

### Changed

- Search installed Apps by name or publisher, filter pinned copies, and open the public catalog from My apps.
- New App installations preselect requested permissions, including optional ones. Existing permissions survive updates. Apps without a text-model override follow the first active Chat model.

## 0.1.0-beta.17 - 2026-12-02

### Added

- Generate a 512 × 512 PNG on this Mac with SD-Turbo or LCM DreamShaper v7. Install either model in Discover on macOS 15 or later.
- Ask about PNG attachments in local Chat with SmolVLM2 500M or InternVL3 1B on macOS 13.3 or later.
- Let installed Mini Apps request local image recognition or generation with user approval. Cove displays the review and shares only the approved answer or PNG.
- Read Japanese aloud with Supertonic 3, a 398.9 MB model with ten preset voices.

### Changed

- Give standalone Mini Apps more room with a single-row toolbar. Use shared controls throughout the Chat Surface.
- Let Mini Apps show their own speech playback controls after a Cove confirmation. Cove supplies a compact Stop button for existing Apps.

### Fixed

- Pause a Mini App action's timeout during image review so the App can receive the result after approval.
- Sign the image worker and its library when preparing an existing Mac package for notarization.

## 0.1.0-beta.16 - 2026-12-02

### Added

- Capture a screen area from the Mac menu bar and review its screenshot and editable, locally recognized text in the Quick Panel. Send the image to a vision-capable model or remove it to send only the text.
- Open installed Apps beside Chat in a resizable panel or in a separate tab. Search up to five installed copies with `@`, and find, pin and reopen Apps from the compact local library.
- Review packaged App guidance and select records before adding a removable context source to a Chat draft. Optional saved App views in answers render only the submitted snapshot; inline views cannot read live databases, run actions, call AI or write to Chat.
- Add the TrustedRouter Provider preset. Refresh a saved profile's model list to replace an unavailable model. For routing pools, the model picker and suggested Debate rates show published upper prices for input and output.
- Let foreground Mini Apps request confirmation, show notices, import or export UTF-8 text files, and read text aloud with a local device voice. File and speech requests require a grant and a user action in Cove.
- Extend the App SDK, manifest, author guide and starter for panel, page and inline views. Authors can declare a minimum host version and check which SDK methods a surface offers. The new manifest fields require beta 16 or later.

### Changed

- Upgrade the local database from schema 32 to 33 for image-only turns. To return to beta.15, restore a backup made before upgrading.

### Fixed

- Apply theme colors immediately when Reduce Motion is on.
- Discard a Provider connection test result if its settings changed while the test was running.

### Security

- Update the NearAI SDK's transitive WebSocket dependency to `ws` 8.23.0, which fixes unbounded buffering of automatic pong responses. [Upstream advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)
- Support optional Ed25519 App package signatures with `coveapp keygen/sign`, and require the same signing key when updating a signed copy. Signatures prove package integrity and key continuity, not an author's official identity.
- Deny optional device, capture and clipboard permissions in App documents and containers, disable DNS prefetch, and bound host RPC request rates. These measures retain the trusted-code model and do not promise complete network or process isolation.
- Bind App-to-Chat handoffs to their opening conversation, reject stale destinations, and exclude local App view-routing metadata from both ordinary and Project provider prompts.

## 0.1.0-beta.15 - 2026-11-30

### Added

- Import a personal Mini App from a folder or a ZIP-based `.coveapp`. Each installed copy has its own interface, local SQLite database and permissions. Run its actions from browser Chat and add selected results to the draft.
- Validate, preview and package browser Apps with the bundled `coveapp` CLI and Tiny Notes starter. Update an existing copy with a backup, export its package and database, or recover the previous version with its data.

### Changed

- Reorder interactive card rankings by keyboard, mouse, pen or touch. Expanded cards keep their controls in place during autosave and show choices and budget changes with reduced-motion support.
- Upgrade the core database from schema 29 to 32, retaining existing Chat data. To return to beta.14, restore a data backup made before upgrading.

## 0.1.0-beta.14 - 2026-11-26

### Added

- Set up OpenRouter, OpenAI, MiniMax, Ollama, and LM Studio from Provider presets. Loopback local servers can use None authentication or an API token when required.
- Install and independently select Qwen2.5 1.5B Instruct, Qwen2.5 Coder 1.5B Instruct, and Gemma 3 1B IT as verified Q4_K_M local chat downloads.

### Changed

- Point the fixed NearAI preset at production while preserving existing preset identities, credential references, and model selections. Test the connection to check production access.
- Raise Discover's default file-size ceiling to 1.5 GB while retaining smaller filters. Existing local models remain independently supported.

### Fixed

- Reject MiniMax application-level validation errors even when HTTP succeeds, preserving the working Key when a replacement fails.
- Recognize equivalent preset endpoints with explicit default ports and use OpenAI's completion-token limit field.

## 0.1.0-beta.13 - 2026-11-26

### Added

- Interact with cards in Chat and the Quick Panel when using one eligible external model. Rank options, adjust a budget with sliders, edit text with a live preview, or reveal hints and check quiz answers. Edits save on this Mac.
- Send a card’s current values to the selected model with **Continue**, or select **Include card** to discuss them alongside a typed question and attachments.

### Changed

- Review card context locally before sending. Later turns use compact card summaries while the original replies remain available in conversation history.
- Upgrade SQLite to schema 29 to retain card definitions, saved values, and submission state.

## 0.1.0-beta.12 - 2026-11-25

### Added

- Bring selected text into the Quick Panel with Ask Cove in macOS Services.
- Animate the Continuum welcome ribbon while it is visible and motion is enabled.

### Changed

- Upgrade SQLite to schema 28 for refreshed Project PDF indexes. Saved conversation snapshots and original files are retained.

### Fixed

- Keep local document search and result actions visible while reviewing compact excerpts. Recover horizontal PDF text split into single glyphs and offer to update older local PDF indexes from their saved originals.

## 0.1.0-beta.11 - 2026-11-24

### Added

- Configure system, manual HTTP/HTTPS/SOCKS5, or direct model download connections in Settings > Network. Test download sources in the app and open network settings from a failed download.

### Changed

- Use Control-Option-C for the optional Quick Panel shortcut, preserving its enabled or disabled setting.

### Fixed

- Bring the Quick Panel forward after menu invocation, support other apps' full screen and Stage Manager spaces, recover its position when reopening on another display, and return focus on dismissal.
- Honor ordered system/PAC proxy fallbacks without inventing direct routes, bound connection probe bodies across redirects, and associate proxy validation errors with their input.

## 0.1.0-beta.10 - 2026-11-24

### Added

- Open the macOS Quick Panel from the menu bar or with Control-Option-Space. Type, paste, or drop a supported file, keep the panel pinned for reference, and open the same conversation in the full workspace.

### Changed

- Resume interrupted inference and speech artifact downloads on retry, with validated HTTP ranges, full integrity checks, and explicit partial-download cleanup.
- Deduplicate local search results by original sections and add a user-controlled similarity filter with empty-result guidance.
- Show local inference waiting, preparation, and generation activity; unload the previous inference model on switching to bound retained memory.

### Fixed

- Use unsaved volume and CPU settings for voice previews, allow clearing preview text, and preserve speech drafts when switching capability views.
- Save effective local output limits per attempt without changing remote comparison targets or workspace preferences. Disclose the local token budget in context review.

## 0.1.0-beta.9 - 2026-11-23

### Added

- Add opt-in Debate read aloud with ordered local speech playback for new participant turns, installation/settings guidance, queue status, and explicit stop/navigation cleanup.

- Added five managed local speech downloads, per-model voice/speed preferences, English/Chinese routing, voice preview, and answer read aloud with pause/stop and WAV export. Speech remains independent of chat Providers and works offline after installation.

- Add independently selectable Qwen3 0.6B Abliterated Q5_K_M (444.4 MB) with verified installation, non-thinking local inference, model-specific history provenance, and local-only execution alongside the existing Qwen2.5 model.

- Integrate On this Mac capability management and in-place installation with composer tools, explicit local chat selection, scoped Project material search, and saved server-enforced local-only execution policy. SQLite schema 26 preserves existing fixed-source behavior and frozen payloads.

- Local Projects with reusable instructions/background, fixed file/webpage sources, conversation moves, scoped history, and context usage inspection.
- Independent project input snapshots shared by ordinary and NearAI targets/retries, content-addressed originals, preserved revision-conflict drafts, and same-project continuation for oversized conversations.

- Expand Local models from seven to 27 entries across eleven tasks, including translation, Chinese OCR, speech synthesis, image tools, audio preparation, language identification, and additional small chat families. Add Cove-integration and multilingual filters, finer size limits, source revisions, model-license links, and explicit explore-only badges.

- A curated Local models page with task/language/weight-size filters, artifact details, source links, and managed, integrity-checked BGE Small Chinese (26.5 MB) and Qwen2.5 0.5B (491 MB) downloads.
- Explicit local document indexing and semantic search, original-section previews, selected result attachments, persistent citations, and separate document/model deletion controls.
- A managed `On this Mac` offline chat Provider with streamed output, Stop controls, saved model/runtime provenance, and ordinary conversation history.

### Changed

- Fix local-search submit isolation, local-only retry enforcement, private inference worker transport/deadlines, scoped Project source invalidation, and local speech text, playback, and cleanup regressions found during review. Preserve in-flight settings edits and repeated settings navigation.

- Replace remaining native form controls and disclosure widgets with shared custom components across Discover, speech settings, Projects, Chat, Debate, and verification. Preserve keyboard navigation, focus restoration, form values, and streaming reasoning state.

- Streamline On this Mac discovery with separate integrated/explore-only groups, compact filters, file-size sorting, progressive candidate browsing, and preserved filters across Installed/Discover switching.

- Move Projects into a dedicated directory and project home. Ordinary chat keeps a compact navigation entry; global New chat stays ungrouped, and conversation menus own project moves.

- Upgrade SQLite to schema 27. Older services reject upgraded databases; retain a compatible backup before upgrading if downgrade is needed.
- Clear-history retains live Project settings and fixed sources. Project dissolution preserves Conversations; project deletion previews retained historical copies outside its current members.

- SQLite schema 25 adds local document originals and versioned embedding indexes. Older services reject upgraded databases; clearing chat data also clears the document library while keeping installed weights.
- macOS packages include a signed, pinned llama.cpp runtime. Optional native inference requires Apple Silicon and macOS 13.3 or later; unsupported catalog entries remain discovery-only.

### Fixed

- Sign bundled inference and speech workers and libraries before the enclosing app when notarizing a CI-built package locally.

- Cancel pending document operations when their dialog closes, release late source previews, and process library imports beyond four files without silently discarding the remaining selection.
- Keep cleared libraries empty during concurrent document parsing and late cache refreshes, while preserving installed model weights.
- Serialize local model removal with Generation admission, reject already canceled local work, and terminate native workers when Stop occurs before response headers.
- Remove orphaned temporary weight downloads on retry or model removal, and reject source callbacks retained by a previous conversation.

- Keep Local Service reads and commands active without internet, including offline workspace startup, local model selection, sending messages, and stopping generation. Browser offline state no longer pauses loopback requests.

## 0.1.0-beta.8 - 2026-11-21

### Added

- Opt-in autonomous Web search for chat and Model Comparison, with Tavily/Linkup/Exa Keychain configuration, per-attempt request limits, verified NearAI tool requests, saved evidence, References, and local research traces.
- Explicit public webpage reading with bounded credential-free retrieval, session-bound previews, and saved source text/provenance shared by ordinary and NearAI inference, retries, branches, citations, and exports.

### Changed

- Refine Web search setup into connection, usage limits, and advanced options with shared custom selectors, numeric steppers, and a compact composer toolbar.
- Streamline the Launcher menu, keep login launches quiet, expose direct service recovery and Provider setup, and retain discovered updates under one menu with installed-version release notes in About Cove.
- Migrate automatic research policy, traces, and saved web sources to SQLite schema 22. Older services reject upgraded databases.
- Provide a consistent drag-to-Applications DMG layout with a Retina installation background and an Applications shortcut.

## 0.1.0-beta.7 - 2026-11-19

### Added

- Cited Debate stage summaries for new ideas, supported position changes, and open questions, using a selected model seat and the existing service or NearAI verification transport.
- Cumulative Debate token/cost estimates, optional budget reminders and automatic pause, editable rates, and service-owned turn intervals. Summary calls and reported failed/stopped usage count toward budgets independently of transcript pagination.

### Changed

- Guard persisted Debate budget and summary controls with schema 21. Existing debates retain disabled summaries and budgets until configured; older services reject upgraded databases.
- Compact standard and Focus Debate layouts, group workspace actions, grow the intervention field with its content and container width, and shorten live-brief previews.

### Fixed

- Authenticate NearAI keys before trusting the public model catalog. Open Provider settings on the active connection, follow delayed profile selection, and preserve manual drafts and connection-test status during metadata-only saves.
- Keep the canonical Debate topic visible after renaming its history entry, and make New debate available in Focus mode.
- Clear accounting markers for rejected browser claims before restart recovery, retain original completed summary responses with invalid citations in Details, and retry unclaimed summaries without repeating settled paid analysis.

## 0.1.0-beta.6 - 2026-11-19

### Fixed

- Preserve terminal Stop and committed round cursors through storage failures, close shutdown/Pause admission races, and retain browser results accepted before expiry.
- Load full browser verification evidence from checkpoints, guard stale inspection requests, protect pending intervention drafts, and preserve intervention replay beyond the history window.

- Distinguish expired local browser authorization from Provider connection failures in setup, and show how to reopen an authorized session.
- Include configured NearAI catalogs in Debate model seats and execute their turns through the existing browser verification transport, with exclusive claims, bounded waits, and explicit recovery.

### Added

- A history toolbar with remembered activity/type filters, clear/reset actions, filtered local search, and current Debate state/round labels in active and archived history.
- Debate Focus mode with a full-width transcript, participant activity, emphasized turn cards, an on-demand live brief, and preserved debate controls and intervention drafts.
- Continuous Debate mode with two to four model seats, roles, blind openings, rotating turns, versioned rules, round-boundary interventions, attributed checkpoints, local history, and transcript exports.
- Service-owned scheduling with pause, step, resume, immediate stop, bounded context, Provider-error recovery, and paused restart recovery. Service-driven models continue with the browser closed; NearAI participation requires the debate page to remain open.

### Changed

- Default new Provider setup to OpenAI-compatible with blank identity/endpoint fields. Changing connection type clears the previous draft credentials, model catalog, and connection-test state.

- Migrate SQLite to schema 20 for Debate Sessions and their turns/interventions. Older services reject the newer schema. Debate supports both service-driven and browser-verified NearAI models without changing their transport requirements.

## 0.1.0-beta.5 - 2026-11-18

### Added

- Selection-based side conversations and an answer workbench with local editing, bounded undo/redo, reviewed model revisions, and Markdown download.
- Observed Generation timings, Provider-reported token usage, and optional estimates from browser-local model rates.
- Model brand icons and advertised catalog details, with favorites, recent models, capability/context/price filters, and saved model combinations.
- Edit-and-resend branches that preserve the source turn's exact selected context and saved attachments without changing the original conversation.
- Local LaTeX rendering for inline/display formulas, matrices, and aligned equations, including contained scrolling in Model Comparison. Fixes [#25](https://github.com/tokenfunplus/cove/issues/25).

### Fixed

- Preserve branch cancellation during loading, revision failures, unsent edits, token counts, verification details, and reading updates across asynchronous transitions.
- Apply conservative local picomatch and bundled Rollup parser patches for GHSA-fc5q-39xc-vjpf, with a checksum-verified CI audit gate.
- Separate structured Provider reasoning from answer text and collapse it after streaming, including the NearAI Gateway Responses path.
- Preserve the reading position while reasoning folds or streamed content changes, and show how many answers changed while following was paused.
- Use themed filter menus with correct nested Escape, focus, and narrow-screen behavior instead of operating-system dropdowns.

### Changed

- Combine performance, immutable Provider/Privacy details, and verification reports in one Response details dialog, while keeping verification failures visible.
- Show elapsed generation stages, a stop action for prolonged waits, and applicable recovery controls after failures.
- Migrate SQLite from schema 16 through 19 for optional metrics, separate reasoning, and branch provenance. Older services reject the newer schema; preserve a compatible backup for downgrade.
- Bundle KaTeX 0.19.1, its fonts, and selected LobeHub model icons locally with license notices; retain the existing CSP and original message source.

## 0.1.0-beta.4 - 2026-11-17

### Added

- Search local conversation titles and saved user/assistant text with Unicode-aware matching, bounded excerpts, archive filtering, and turn navigation (#17).
- Index local message bodies with a backfilled SQLite trigram index (schema 16); retain short-query scans and refresh active searches when saved history changes.
- Discover newer published beta, release-candidate, and stable versions through an explicit Launcher beta-update action, with SemVer ordering and an official Releases fallback (#21).

### Fixed

- Confirm before discarding unsent text or attachments when switching conversations, starting a new chat, or changing archive views; preserve drafts when staying or cancellation fails, and protect edits while creating a conversation (#18).
- Include Selected Answer, context-skip, and unresolved-comparison state in grouped Markdown exports without changing saved context (#19).
- Keep answer selection atomic with retries and archived search results ordered by archive time.

### Changed

- Keep Browser Session credentials in per-tab, origin-scoped storage and explicit request headers rather than host-wide cookies.
- Validate requested Provider/model targets against current catalogs and retain Private TEE requirements across retries.
- Harden Provider connection updates, credential replacement, generation transitions, and stream handling.
- Add detached publisher signatures for published downloads and require pull-request checks on the main branch.
- Prepare build 4 with updated onboarding, configuration, history-search, draft, export, and beta-update documentation.

## 0.1.0-beta.3 - 2026-11-16

### Added

- A compact conversation timeline with turn previews, click-to-jump navigation, and browser-local bookmarks that store message references only.
- A compact native Launcher menu with authenticated New Chat and Settings shortcuts, opt-in launch at login and Control-Option-Space, grouped troubleshooting, private diagnostic summaries, and a version link to the matching GitHub Release tag.
- Focus mode with an expanded reading area, compact header and composer, reversible sidebar layout, and an Exit Focus action with Escape support.
- Position Jump to latest above the actual composer and context-choice height, including attachment and multiline drafts.

### Fixed

- Render the menu-bar wave mark through AppKit so SwiftUI cannot silently display an empty named image from the packaged resource bundle; show a system wave symbol if the resource is missing.

### Changed

- Update x/sys and add CodeQL, OpenSSF Scorecard, and active fuzzing to repository security checks.
- Publish build 3 with updated setup, Focus, timeline bookmark, and beta compatibility documentation.

## 0.1.0-beta.2 - 2026-11-15

### Added

- File chat with local text/code/PDF parsing, immutable source snapshots, original-file downloads, source citation navigation, and draft/saved Provider context inspection.
- Bounded PDF parser subprocesses and application input limits; see ADR-0025 for supported files and compatibility.
- A user guide covering setup, file chat, comparison context, and beta updates.

### Changed

- Unify the Chat Surface, favicon, macOS application icon, and menu bar around the blue and teal Cove wave mark.
- Load menu-bar image resources from the installed application bundle and test startup without the original SwiftPM resource directory.
- Refresh the README, release documentation, and product website for the second signed and notarized beta.

- Detect failed/incomplete Gateway Responses SSE events before receipt lookup and display bounded upstream errors instead of misreporting them as cryptographic verification failures.

- Reuse authorized Keychain reads within the Local Service, coalesce concurrent reads, and preserve fresh version/write checks during rotation. Evict cached keys on deletion or missing-item checks.
- Stop automatic Provider catalog retries and focus/reconnect refreshes that could repeatedly open macOS authorization dialogs. Explicit connection tests can recover denied catalog reads.

- Preserve attached source text in selected/frozen context, target retries, history, and Markdown/JSON exports. SQLite schema 14 preserves existing history; original file bytes stay out of exports.
- Enforce cancel-and-wait in Chat before direct conversation deletion removes source records.

## 0.1.0-beta.1 - 2026-11-15

### Added

- Add a synchronized release-version command and the first Apple Silicon beta package.
- Support local signing and notarization of CI-built Mac packages without installing full Xcode locally.
- Add SVG and PNG browser favicons using Cove's conversation mark.
- Embed the NearAI Cloud verification center with local saved-details fallback, bounded report projection, theme support, and connection recovery.
- Add code-block language labels and clipboard success/failure feedback.
- Open verification details directly from message status labels, show gateway evidence from gateway shortcuts, and support keyboard navigation in local evidence tabs.

- Contributor guidance, an MIT license, security reporting instructions, and issue and pull request templates.
- Architecture, privacy, development, and release documentation.
- Repository checks, dependency maintenance configuration, and isolated local-service test data directories.
- Update manifests attached to GitHub release artifacts.

### Changed

- Align the Go service's compiled deployment target with the app's macOS 13 minimum and reject incompatible release binaries.
- Sign local macOS service builds with an available certificate-backed identity and a fixed identifier, preserving ad-hoc fallback for machines without certificates.
- Fix scrolling in long model lists inside settings, bound dropdown height, and clarify selected options and search results.
- Disconnect slow event subscribers without blocking generation or cancellation.
- Expire abandoned browser Generations on the Local Service, including retries, while allowing grace for normal browser settlement.
- Run production browser acceptance in CI and retain its synthetic screenshots and accessibility evidence.
- Renamed the supplied Secure Chat / TBD application to Cove, including package names, bundle identifier, and local application namespace.
- Standardized project text and the interface on English while preserving Unicode conversation support.
- Made Keychain the default credential store; plaintext test storage is an explicit opt-in.
- Upgraded the NearAI inference SDK to 0.2.1 and refreshed affected build and test dependencies.
- Load the private inference SDK on demand and release its response cache after verification.
- Prevent stale busy errors while a completed generation finishes worker cleanup.
- Removed internal planning files, machine-specific documentation, unused translations, and checked-in production web bundles.

The first Cove test release is `0.1.0-beta.1`; `0.1.0` remains the planned first stable release. Cove uses a separate data directory and Keychain namespace from earlier TBD installations; no automatic data migration is performed.
