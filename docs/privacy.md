# Privacy and trust model

## Where information goes

Opening **Pair a Phone…** does not contact a pairing site. In **Standard**, choosing **Show QR Code** contacts the configured [pairing site](phone-access.md). The default is `https://www.hicove.io`. The host receives request metadata including IP addresses and timing, a random room identifier and encrypted signaling. A matching answer consumes the offer. Unused rooms become inaccessible after two minutes. Expired ciphertext may remain until cleanup. The QR fragment contains a one-use secret and may appear in scanner history. Keep it private.

**Local HTTPS** serves the bundled page and one-time encrypted signaling on the private Wi-Fi interface. The phone helper starts its listeners only when asked to display the QR code. Nearby devices on that subnet can request the static files. The single-use QR secret and approval on the Mac are still required to access data. Cove stores one TLS identity in the Mac Keychain. The issuer signing key is discarded after issuance. Only a public certificate is exported. Phone certificate trust is separate from pairing permission and remains until removed or expired. See [certificate setup and removal](phone-access.md#local-https).

Trust the site or Mac supplying the phone code. Chat text, answers, names of selected Mini Apps, their interface resources, database requests and results travel on a direct encrypted WebRTC channel. An approved phone can read checked copies. Editing and deletion require separate per-copy grants, which expire at disconnect. **Allow All** selects every available permission for the listed copies, including editing and deletion. Review the selection before approving. Optional per-copy text and voice approvals allow the phone to submit prompts or text to local Mac models. Prompts, generated text, packaged music and synthesized audio use the same direct channel. The trusted phone page decodes narration and keeps its audio outside the Mini App frame. Following an answer link opens the destination in a separate tab. No grant carries over to a later pairing. The phone page keeps them in memory. Revoking access cannot erase screenshots or text already delivered. Saved Chat turns remain on the Mac.

With **Phone camera** enabled for a copy, the trusted phone page can take or select one photo. Compatible requests can also take three photos in one sequence. Live video stops after the final capture. **Share photo** gives the named Mini App one re-encoded JPEG on the phone. **Share all 3** gives it the entire reviewed set. If the App requested a look, it also receives the preview settings. The App receives no live stream, original file, filename or device identifier. Capture alone sends no photo to the Mac. After sharing, the App can store photos on the Mac if editing is allowed or submit them to separately approved tools.

Disconnecting stops new access on the Mac. Until the phone detects the disconnection or permission change, someone using the phone may still confirm sharing reviewed photos with the open Mini App or exporting a local file. Disconnecting cannot recall a photo already shared or stop a file transfer already handed to the phone's operating system.

On a paired phone, the Mac user can approve photo recognition, image text extraction and audio transcription separately for each Mini App copy. Images and audio for these tools travel to the Mac for local processing. The trusted phone page controls recording. The Mini App receives the transcript and can save it or a photo it submitted.

An eligible Mini App can request a separate five-minute Wi-Fi transfer from an iOS Shortcut. The user approves the receiver and chooses whether to share a specific receipt with the App. A paired handoff can pass a single-use ticket to Shortcuts on the phone. The ticket carries no measurements. Treat it as private and use only a trusted shortcut. See [phone permissions and recovery](phone-access.md#photos-audio-and-shortcut-transfers).

| Information | Location or destination |
| --- | --- |
| History, settings, snapshots, completed verification records | Local SQLite database under `~/Library/Application Support/cove/` |
| Results waiting for a database write | Private files under `cove.sqlite.pending/` beside the database. A completed result may include the answer, reasoning and measurements. These files follow the database backup and protection settings and are removed after recovery. |
| Structured reasoning, Generation Metrics, and edited-prompt branches | The same local SQLite database; completed assistant reasoning remains separate from the answer body |
| Submitted original files and extracted source text | The same local SQLite database; original bytes are excluded from conversation exports |
| Provider Keys | macOS Keychain by default |
| Prompt, System Prompt, selected context, generation parameters | Configured model provider |
| Attached document text | Selected Providers receive extracted text as part of the prompt and later selected context. Original document bytes stay local. |
| Submitted PNG images | Selected vision-capable Providers receive the image pixels with the request and when its turn is included in later context. |
| Explicit webpage reading | The supplied website and its public redirects receive a credential-free HTTP request from your Mac |
| Prepared webpage text and metadata | Bounded Local Service memory until release or service exit; preview tokens become unavailable after fifteen minutes |
| Unsent Ask Cove selections | Launcher and Quick Panel memory |
| Submitted webpage bytes, source URLs, read time, and extracted text | Local SQLite source snapshots; extracted text and metadata also enter model input and exports |
| NearAI encrypted protocol traffic | Fixed NearAI production service (`https://cloud-api.near.ai`), through the Local Service |
| Intel TDX verification collateral | `https://pccs.phala.network` |
| AMD SEV-SNP certificates and revocation lists for AMD model reports | `https://kdsintf.amd.com` |
| NVIDIA attestation evidence | `https://nras.attestation.nvidia.com`, through a fixed local proxy |
| Selected verification metadata when opening verification details | `https://cloud-stg.near.ai/verify`, in an embedded viewer |
| Manual update check | Cove's GitHub release manifest |
| Markdown or JSON exports | Files downloaded to your device |
| Favorite/recent model IDs, named model combinations, and manual cost rates | Browser-local preferences for the Local Service address; no Provider Keys or conversation text |
| Debate summaries, budget controls, and debate-specific cost rates | Local SQLite database; public statement excerpts go to the selected summary model when a summary is due |
| Formula typesetting, fonts, and model brand icons | Bundled application assets; rendering makes no remote request |

Side Conversations send the selected passage, question and their own selected history, together with the workspace System Prompt, to the active Providers. Workbench revision requests send the current working draft, editing request, and optional selected passage. These separate conversations inherit their source conversation's current Project when created. If assigned to a Project, each new Batch also sends a snapshot of that Project's instructions, background and fixed sources to every selected Provider. This does not copy the source conversation's full history. Both requests and their completed answers are saved as separate local conversations. Merely opening a tool or editing a draft makes no Provider request.

Unsaved working drafts and undo history stay in window memory. Explicitly saved canvases, their last 12 versions and personal and project memories live in the local database. Clearing history keeps them. Deleting or dissolving a project removes its copies. Reopening a saved canvas starts new revision requests outside any project. Adding a memory or comparison text to a draft makes that copy part of the message when sent. The original can be deleted independently.

Visual replies can include a model-authored layout stored with the original answer. Adjusting controls makes no Provider request. **Save state** stores the current values, including any typed fields and pinned scenarios, in local SQLite. Forget the saved state, delete its conversation or clear chat history to remove that snapshot. **Save as Mini App** explicitly creates an independent local copy of the layout, values and scenarios. That copy can contain information from the original chat. It survives clearing history or removing a project. Delete it separately under **Mini Apps → Saved from chat**. A follow-up shares the text you choose to send in the composer.

**Predict with the chat model** is off by default. When enabled, Cove may make one additional request to the same Provider and model after a new single-model text reply. It sends excerpts of up to four recent exchanges, including the latest answer. Before taking excerpts for a remote prediction, Cove checks the complete message text for sensitive information. It skips requests that require review. Excerpts may still quote private information. Cove removes recognized reasoning blocks and interactive card data, keeping only the surrounding conversation text. It omits card submissions and skips prediction if the latest reply has no usable text. It does not add files, project sources, saved memories or your unsent draft. A verified NearAI gateway reply can inform the draft for its own turn without becoming a Selected Answer for future turns. The prediction is not saved as a chat turn. Provider charges may apply even if you cancel after the request starts.

After you install **Cove Intent**, **Tasks** can check drafts locally for tools, skills and installed Mini Apps. In full Chat, the Local Service can also match complete drafts of up to 512 characters against visible memories. Inline results show only the count. Suggesting memories to save while typing is off by default. Both settings are under **Tasks → Local suggestions → Settings**. Saving a training example stores the example text and labels in the local database. Clearing chat history removes examples and chat-only memories. Saved skills remain until deleted or their project is removed.

**Cove Intent** is optional. Choosing **Install Cove Intent** or **Check and update** under **Settings → General → Cove Intent** requests version information from GitHub. When needed, Cove downloads public weights from Hugging Face or GitHub and verifies the SHA-256 digest against the GitHub manifest. These requests use the download proxy settings and include no drafts, corrections, memories or app inventory. **Uninstall** removes the model and stops matching. It keeps local corrections.

A prepared memory attachment expires after fifteen minutes. Changing, pausing or deleting the memory invalidates that attachment. Recall excerpts and text copied into drafts are independent copies. Sending shares the reviewed text with the selected models. Confirming a Mini App action shares the displayed fields with that App.

Opening Memory can suggest a sentence from the current draft. **Find related** checks active personal and current-project memories on this Mac using a ready local embedding model or keyword matching. Looking up a match does not save the draft or send it to a chat Provider. Memory source links store identifiers in the browser.

**Compact history** uses original questions and reply excerpts. Answers may quote attachments. Check the new draft before sharing it. **Send next** and **Redirect** authorize another Provider request. A stale turn or changed Provider Profile prevents the queued request from starting.

Temporary chat uses only a managed local model and the current panel transcript. Closing the panel drops that transcript. Arena picks stay in browser storage until reset. They include the task, eligible provider and model IDs, elapsed time and estimated cost where available. Recent tool suggestions remember only the last tool type. An optional local quality study records timing and counts, fixed task categories, outcomes and study days. Stop or delete it under Studio → Insights. These browser records have a separate lifetime from chat history. Reading positions and marked decisions store references without message text.

 General model pricing preferences stay browser-local. Rates explicitly saved with a debate are copied into its local record so the Local Service can enforce estimated budgets while the page is closed. Stage summaries use public answers only, with an additional call to a selected participant model. Generation Metrics contain timing observations and optional Provider-reported token counts; they are not billing receipts or independently verified performance evidence.

Structured Provider reasoning is retained locally and in exports, but is excluded from later selected-answer context. Older text containing explicit reasoning tags retains its original saved body and context behavior. Collapsing a Reasoning section changes presentation only.

Editing and resending a saved prompt creates an independent conversation with copied selected context and original source snapshots. Current model, System Prompt, and generation settings determine the new request. Deleting the source conversation does not delete the branch's retained copies; remove each conversation when clearing that content. Copied verification records describe the original responses and do not represent new verification of the branch.

Cove has no account, cloud conversation store, or synchronization service. Remote providers still receive information. Custom local providers use loopback HTTP; other custom endpoints require HTTPS.

## Local storage

Cove uses an unencrypted SQLite database by default. On macOS, optional [data protection](development.md#encrypted-data-volume) stores the main SQLite database, journals and Browser App data on an AES-256 encrypted sparse bundle. Exports remain unencrypted. Filesystem permissions and operating-system protections such as FileVault govern access at rest. Deleting history does not delete provider records, backups, or exports, and is not a secure-erasure guarantee.

After a successful Keychain authorization, the Local Service reuses that Provider Key in process memory for up to ten idle minutes. Rotation, deletion, screen lock notifications and Clear cached keys in Settings also release cached references. Already running requests can retain their own copy. Concurrent requests share the initial read. A key changed outside that running service may require a restart before ordinary requests use the new value. This avoids repeated system authorization dialogs without changing Keychain access controls or copying keys to browser storage. See [authorized Keychain reads](adr/0026-reuse-authorized-keychain-reads-without-passive-retries.md).

Attachment and draft-context previews are parsed locally without contacting a Provider or persisting the draft. Accepted file turns save the original bytes and immutable extracted text; removing their conversation or clearing history removes these records. Markdown and JSON exports include extracted text and source metadata, so handle them like the conversation itself. Draft attachments are lost on navigation or reload. Source citations open saved text; they do not independently verify the document or the answer.

Ask Cove receives the plain-text selection that the source app supplies to macOS Services when the user invokes it. The Quick Panel displays the execution destination before Send. Only on this Mac applies the same restrictions to imported and typed drafts.

**Capture Area to Quick Panel…** uses macOS screen capture only when invoked. The system picker writes the selected region to a private temporary file. Cove removes the file and runs text recognition locally. Until Send, the image and its editable text stay in the local draft and preview flow. Removing the screenshot from the draft keeps its text available for editing.

`COVE_INSECURE_FILE_SECRET_STORE=1` stores keys as plaintext in an owner-only test file. It is disabled by default and rejected when `COVE_RELEASE=1`. The service warns when this mode is used.

Cove's namespace is `io.github.tokenfunplus.cove`; earlier TBD data and Keychain entries are not automatically migrated.

## Local models and document retrieval

Installing BGE or Qwen contacts Hugging Face and its download infrastructure for pinned weights. Document contents and queries are not part of these downloads. After installation, embedding inference, local search, and the managed `On this Mac` chat Provider run on your Mac without a Provider Key or remote inference request.

Document hybrid search sends the query and eligible passage text through private pipes to a bundled process on this Mac. It receives no Provider Keys or original files and creates no additional persistent index.

Studio search uses local full-text indexes in the same SQLite database as the originals. They cover chat titles and saved message bodies, current canvases, unpaused personal and project memories, and saved audio filenames and transcript passages. The search worker receives the query and bounded candidate text from the selected scope. No Provider receives a search request. Earlier Canvas versions, chat-only memories, unsent drafts, separate reasoning and Temporary chat stay out of Studio search. Clearing chat data removes chat results and saved audio. Independent canvases and shared memories remain. Existing backups retain their own copies.

**Save recording and transcript** in the standalone Find speech tool saves the audio file, filename and timed text in your local database. Personal recordings are searchable across projects. Opening a match loads the recording for local playback. Delete it from its timeline or use **Clear chat data**. These actions leave source files, earlier backups and any text you copied to chats intact.

Approximate vector search uses a separate, disposable INT8 graph alongside the original vectors. The worker receives vectors and graphs on this Mac. Its search process exits after 15 seconds of inactivity. Deleting a document or clearing its index also removes its graph.

Library originals and versioned vector indexes are stored in the local SQLite database without additional encryption; weights are separate files under the local data directory. Search covers only the documents you explicitly select. Choosing results for chat creates snapshots of their original line/page sections. A remote chat Provider receives those selected sections through its normal transport. Local processing does not change the destination of a separately selected remote Provider.

Deleting a library document removes its original, vectors, and pending result tokens. Saved conversation snapshots remain until those conversations are removed. Removing the embedding model deletes indexes but keeps library originals. Clearing chat data removes the library and conversation snapshots while retaining installed model weights. Source citations navigate to saved original sections and do not certify the model's claims.

Project materials marked Search when needed are indexed within their Project and excluded from fixed Project input. Search results enter a turn only after explicit selection. Their originals stay in the Project blob store; accepted chat attachments retain independent copies. The execution line distinguishes where search runs from where each answer is generated.

Only on this Mac restricts new chat and answer-tool inference to managed local models and blocks Web Research and external webpage preparation. The service validates the submitted policy and saves it with the Batch for retries. Explicit installation downloads and separately running Debate sessions remain outside this chat-specific restriction.

## Verification claims


Supported NearAI models can use browser-side end-to-end encryption and hardware attestation. Availability depends on the model's advertised mode. A model TEE receipt, a gateway receipt, and an unverified ordinary response are distinct results.

Browser Fetch does not expose the remote TLS peer certificate. The browser path does not pin that certificate against an attested fingerprint. HTTPS alone does not prove confidential model execution.

Saved evidence is historical. Opening its details does not automatically rerun cryptographic verification. The Local Service accepts completion records from the authenticated browser and does not independently repeat all SDK cryptography. A modified browser or compromised local account can falsify local records; persisted labels are not third-party-verifiable audit certificates.

The embedded NearAI viewer displays Cove's supplied report rather than independently verifying it. It receives model/completion identifiers, signer metadata, measurement hashes, and supported hash-only response receipts. Provider Keys, chat content, raw evidence, and deployment configuration are excluded. Saved local details remain available if the remote viewer is unavailable. See [ADR-0023](adr/0023-embed-nearai-verification-reports.md).

## Provider integration and dependencies

The NearAI SDK is pinned to `0.5.0`. The preset uses the production endpoint `https://cloud-api.near.ai`. Existing staging presets follow the compatibility rule in [ADR 0070](adr/0070-use-nearai-production-preset-endpoint.md).

Private TEE Chat uses E2EE v4. The Gateway and model must both support v4. The model name and streaming flag remain visible for routing. The browser uses the bundled WebAssembly verifier for dstack reports. For AMD SEV-SNP, Cove uses the SDK's default firmware checks and records the launch measurement without comparing it against an allowlist of known deployments.

The SDK transitively includes `elliptic`, which has an unresolved low-severity advisory, [GHSA-848j-6mx2-7j84](https://github.com/advisories/GHSA-848j-6mx2-7j84).

Review `pnpm audit` and the resolved dependency graph before releases. Do not replace cryptographic dependencies through untested overrides simply to silence an audit.

## Reporting problems

Follow [SECURITY.md](../SECURITY.md). Use synthetic content and remove credentials, launch URLs, tokens, and personal information from reports and screenshots.

## Automatic Web search

The globe toggle requests access to web tools. Each turn requires a separate review of the search service and per-model limits before submission. A retry requires another review. The Local Service rejects common credential and email patterns in proposed searches and URLs before logging or dispatch. This heuristic cannot identify all private information. Compatible models choose queries and page URLs within the approved limits. Queries go to the configured Tavily, Linkup, or Exa service; page requests contact the source website. These requests occur outside NearAI encrypted inference. Excerpts then enter the selected model transport. Model verification does not establish the accuracy of external evidence.

Search keys stay in macOS Keychain and are absent from browser responses and exports. Testing a key sends one search request. Per-attempt limits count admitted requests, including failures, and do not cap provider billing credits. Successful duplicate queries reuse local evidence. Queries, source text, timestamps, tool transcripts, and intermediate NearAI proofs remain in local conversation storage; deleting history removes those records. Search settings and keys remain until explicitly changed or removed. The browser remembers per-conversation toggle choices using identifiers and booleans only.

## Shared project input

Turn on **Only on this Mac** in a project's Shared context panel or **Local chat only** in its chat bar. Both controls save the same restriction in the Local Service data directory. All windows must use managed Cove models for that project's new chat turns, including side chats and branches. The composer suppresses Web search and webpage reading while the restriction applies. The window's own local-only preference remains unchanged. Already active requests, separate Debate runs, explicit webpage imports in the project editor and model downloads remain independent.

The service checks both the conversation's current project and the original project of a retried or edited turn. A batch accepted under the restriction keeps it for retries. Moving a conversation out of a restricted project or dissolving that project requires confirmation if future turns could use remote models. Selected history can then travel with a new question. For unrestricted projects the first send to each Provider endpoint requires confirmation for that browser session and destination, valid for fifteen minutes. Switching endpoints requires a new review.

Cove checks text prepared for remote chat, including earlier context and extracted source text, for common credential patterns and email addresses. A match requires a separate confirmation for that request. The check does not classify images, find every secret or replace manual review. Approval prompts omit detected text. A challenge expires after two minutes and is bound to the session, request, destinations and content.

Project Instructions, Project Background and all current fixed Project Sources are included in each new project turn and sent to every selected model Provider through its existing transport. The composer and context inspector show this input before submission. It consumes context and can increase usage. NearAI verification covers its existing inference evidence, not the truth of project reference data. Explicitly reading a fixed webpage contacts that website outside encrypted inference.

Project data, extracted sections and original-byte blobs are stored unencrypted in local SQLite. Saved Batches retain independent text snapshots and references to shared original bytes. Removing a live source or editing a Project affects new turns; historical snapshots remain until their owning history is deleted. Clearing chat history retains live Projects and fixed sources. Dissolving a Project preserves its Conversations. Deleting current Project members can leave snapshots in Conversations previously moved or branched elsewhere; confirmations explain those retained copies. External exports, backups and Provider-held content are outside local deletion.

## Speech

**On this Mac** is the default. Local workers use installed voices and receive no Provider Keys. Installation contacts public model hosts. Local-only desktop answers, Mini Apps, phone readings and the Chrome toolbar speaker use local speech.

**Ask Cove for Chrome** can show the paired Mac's configured speech providers, models, voice IDs and speeds. Only the Mac can use their keys. If you approve a cloud reading in the panel, Cove sends the text being read and voice settings to the named provider. This applies to selections, articles, PDF text and answers. The panel asks on every cloud reading, including retries that need new synthesis. Desktop approval preferences do not apply. Choosing a cloud voice does not change the on-device chat model.

**Cloud speech** is optional. Testing a key or loading voices contacts the selected provider without sending a sample. Cove stores the key separately in macOS Keychain. Preview sends the sample to the named provider. Cove asks before sending an answer or selection unless you choose to remember approval for that provider. This choice applies across chats on this Mac and can be changed in [Speech settings](local-speech.md#connections-and-privacy). Enabling automatic Debate reading asks once for new completed participant turns until disabled. Your speech provider receives the reading text, model and voice choices and normal connection metadata. Its own data retention and pricing apply. Stopping local playback cannot retract text already submitted.

**Automatic reading** is off by default. Enabling it for a cloud provider requires separate approval. In streaming mode that provider can receive text before the answer is finished. Stopping or deleting the answer cannot recall it. Changing or removing a speech key revokes its saved approvals. Connection diagnostics check access without sending a sample. Session usage counts omit the text and key.

Cove keeps audio outside conversation history. Stop releases the current job files. Complete passages can remain in memory for up to 30 minutes of inactivity for replay in the same browser session and conversation. Deleting the chat or shutting down the service clears those entries. You can opt to keep playing while changing chats. WAV, MP3 and M4A exports are encoded locally. Downloaded files use the conversation title when available and remain wherever you save them. See [Speech](local-speech.md).

## Browser Mini Apps

Only import code from authors you trust. App code receives its own instance
storage and explicitly granted capabilities, not Cove session tokens or Provider
Keys. Imported packages may include signatures; these prove content integrity
and continuity with a previously installed signing key, not real-world publisher
identity. Unsigned publisher labels can be copied by anyone.

The host container accepts messages from the sandboxed document only. It pauses an App that exceeds a burst of 240 messages with a refill of 60 per second. Reloading creates a fresh document. The limit protects the host message path and cannot enforce a CPU or memory ceiling for the entire tab.

Browser sandboxing and CSP constrain ordinary network and resource access, but
WebRTC remains a residual egress risk. Arbitrary JavaScript can also affect tab
availability. SQL validation and quotas are guardrails for trusted code, not a
complete hostile-code sandbox. Do not interpret local storage or disabled cloud
AI as a guarantee that malicious App code cannot disclose data it receives.

## Archive retention

Archive retention is manual. Chat Data remembers a 30, 90 or 365 day preference in this browser. Review selects at most 200 old, inactive archived chats, excluding the current selection, phone thread, pinned chats, projects, debates and browser threads. Confirmation rechecks the selection in a transaction before deleting chats and dependent records. This is logical deletion. Projects, the document library, app data, exported files, backups and remote copies have independent lifetimes. Other open tabs may still display previously loaded content until refreshed.

## Development build storage and sharing

A reviewed library summary is visible on the My apps card and in the local app registry. Clear it from the card menu. When you share an action result with another installed copy, the receiving app can read and store the reviewed text. Its existing permissions apply.

[Local backups](adr/0118-back-up-and-restore-local-work.md) contain saved conversations, project policies, app databases, permissions, captions and photos. Backup copies survive deletion of live records. They exclude Provider Keys, model weights, browser storage and unsaved drafts. Keep independent device backups for disk loss.
