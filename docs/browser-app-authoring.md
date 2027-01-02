# Build a personal Cove App

An App is a folder containing `manifest.json`, an HTML entry and local assets.
Cove installs that folder or a ZIP-based `.coveapp`, runs your UI in a sandbox,
and keeps one SQLite database per copy. The App owns its layout, interaction and
business rules. No Cove source changes or application server are needed.

Cove 0.1.0-beta.32 ships SDK 1.26. Mini Apps can receive reviewed browser text
from a compatible Ask Cove extension and declare the requests they can help
with in Chat. See [the surface design guide](#choose-the-task-for-each-surface)
for the page, panel and Chat card workflow. This guide also covers optional
[SDK 1.15 card and panel features](#continue-from-a-card-in-the-panel).

The author kit includes [reviewed local tools](#compose-local-tools-sdk-123),
[phone capture](#one-photo-on-a-paired-phone),
[live camera looks](#live-camera-looks) and
[photo storage and export](#photo-storage-and-export).

Beta 31 lets Mini Apps [check export formats](#check-export-formats) on
the current Mac or paired phone before rendering a video.

Beta 30 introduced [original audio import and WAV export](#original-audio-import-and-wav-export-sdk-124)
in SDK 1.24 and [reviewed tab management](#review-and-move-tabs-in-ask-cove)
in SDK 1.25. Published beta.29 hosts cannot install a manifest that declares
`audio.open` or manage tabs.

## Host and author kit compatibility

| First published host | Authoring features introduced |
| --- | --- |
| beta.15 | Base package format, per-copy SQLite, text generation, editable Chat drafts and manual actions. |
| beta.16 | Chat panel, reviewed context, saved inline views, SDK initialization and capability checks, confirmations, notices, text file import/export and device speech. |
| beta.17 | Local image recognition and generation, plus foreground device speech controls. |
| beta.18 | Managed reading (SDK 1.4), transcription, OCR and background removal (1.5), configured text and speech roles (1.6) and reviewed webpage reading (1.7). |
| beta.19 | Local record thumbnails, two labeled saved image previews and their attachment limits (SDK 1.8). |
| beta.20 | Local microphone recording and call turns, remembered automatic reading and pixel-model approvals, and model-specific pixel requests (SDK 1.12). |
| beta.21 | On-device-only text generation, multilingual managed narration, playback-level visualization, and packaged MP3 audio (SDK 1.13). |
| beta.23 | Installed App suggestions and text handoff in Chat, plus reviewed browser selection delivery and acknowledgment (SDK 1.14). |
| beta.25 | Context review, adaptive card height and draft transfer from a card to its panel (SDK 1.15). |
| beta.26 | Phone connection state, reviewed Shortcut transfers, approved local input tools and database change detection (SDK 1.18). |
| beta.27 | Reviewed browser tables and foreground sessions in compatible extensions, plus camera sequences, local cues and portrait previews on Mac (SDK 1.22). |
| beta.28 | Reviewed local tools, paired phone capture, live camera looks, per-copy photo storage and reviewed export (SDK 1.23). |
| beta.29 | Reviewed MP4 and WebM export on Mac and the bundled phone page. Hosted phone pages update independently. |
| beta.30 | Original audio import and WAV export (SDK 1.24), reviewed Ask Cove tab operations (SDK 1.25), live Chat selections, camera references and managed speech effects. |
| beta.31 | Check supported export formats on each surface with `cove.media.supportsExport` (SDK 1.26). |

Set `min_host_version` to the earliest released host that accepts your manifest and supports your required workflow. Choose the corresponding author kit when targeting older releases. The beta.15 parser predates `min_host_version`, `assistant` and `views`. Each later kit includes the earlier SDK operations.

For a paired phone, wait for `cove.ready` and read `cove.ui.getContext()`.
When `phone` is true and `connected` becomes false, pause writes. Use
`cove.ui.onContextChange` to detect recovery and reread the saved state
before offering a retry. Check `cove.supports("sql.dataVersion")` before
comparing tokens from `await cove.sql.dataVersion()` for changes in the same
running copy. Discard tokens on restart.

The current pairing page reports `phoneCanEdit` for the approved copy.
Offer a phone save only when `connected` and `phoneCanEdit` are both true.
Older pages may omit the field. Editing and deletion have separate grants.
The Mac checks every write, so handle refusals even when the UI showed
a save button.

Check each method with `cove.supports` before showing a control. A phone
can offer `images.recognize`, `images.extractText` or `speech.transcribe`
only with the matching approval. Call `cove.health.receive()` from a user
gesture when supported. Handle cancellation and let the user review
the returned fields and date before saving.

To prepare a new copy before first opening it on a phone, optionally
include `cove-startup.json` at the package root with `format` set to
`cove.startup/1` and `steps` set to the same ordered migration batches as
the App uses on the Mac. Test both a fresh install and an existing copy.
An upgrade with different migration history still needs desktop startup.

Use the kit shipped for your installed Cove release. Stable CoveWeb downloads
and guides target the published host; preview guides and packages require the
matching development build. A development build can retain release metadata
while providing newer features, so do not infer support from version alone.

The SDK is served by Cove at `/cove-sdk.js`; never bundle a copy or send raw
postMessage calls. `cove.version` reports host release metadata and
`cove.sdkVersion` identifies the SDK API. Await `cove.ready` before displaying
host-dependent content, then use `cove.supports?.("ui.openPanel")` for optional
features. It reflects the current surface, not model configuration or permission.
An inline snapshot cannot gain SQL or AI access with feature detection.
`ready` rejects if initialization times out; show an error and a reopen hint.

For an App that requires beta.16 features, set
`"min_host_version": "0.1.0-beta.16"` in the manifest. Starting with beta.16,
Cove checks this field before validating other manifest fields and shows an
upgrade instruction if the required release is newer than the installed one.

Known Finder metadata (`.DS_Store`, `__MACOSX/`, `._*`) is ignored consistently
by import and packaging. Other hidden paths, traversal, duplicate paths and
symlinks remain invalid. Migrations and your App resources must not use those
metadata names. Uncaught errors are reported to the host as a category only;
never embed credentials or private data into diagnostic messages.

From beta.21, include MP3 audio in the package and use a relative URL with an
HTML audio element. Start playback from a user control. Set
`crossOrigin = "anonymous"` before setting the URL when using a Web Audio
media element source. Audio counts toward the 32 MiB expanded package limit.
Remote media URLs remain blocked.

## Suggestions in Chat

Cove can show an enabled panel by its installed name after an ordinary Chat answer. Existing panels can match through their manifest description and action descriptions. Local matching uses the requested output and a bundled Chinese-English term index as well as sentence similarity. A request to open an installed copy by name offers to open its panel without transferring text. Authors can specify up to four example requests in the languages their App supports:

```json
"views": {
  "panel": "index.html",
  "suggestFor": ["Build a shopping list for these recipes."],
  "accepts": ["text/plain"]
}
```

Choose specific examples that name both the operation and its subject. Include
localized variants for your users. Generic requests such as `I need a plan`
can match many panels. Cove can omit the suggestion when the evidence is weak
or ambiguous. A matching reviewed task takes precedence over panel suggestions.
Explicitly requesting an installed copy by name remains available with App
suggestions enabled. Multiple copies still require a choice.

Selecting the name opens that installed copy. With `accepts: ["text/plain"]`, the button also identifies the source the reader will share. In the panel, read `cove.ui.getContext().suggestedText` after `cove.ready`. When present, it contains `{origin: "passage" | "answer", text: string}` with up to 12,000 characters from one pasted passage, one plain-text attachment, or the current answer. Treat this as user content. A panel without this declaration opens on its own. Opening through the normal App picker also leaves this field empty. App code owns processing, editing, and sharing its results through the existing chat cards.

### Optional host features in Beta 30

- Put a UTF-8 `sample.json` file at the package root to offer a plain-text example before installation. Use the [starter format](browser-app-starter/sample.json). Keep it within 16 KiB, with up to five examples, titles up to 80 characters and bodies up to 800. Use synthetic content. Cove ignores malformed examples and never executes the package to render this preview.
- Declare a manual `library.resume` action returning a short single-line text result. The user can edit and pin up to 160 characters to the installed copy's library card. A count or unfinished step is usually sufficient. Never return private record contents by default.
- A reviewed action result from another copy can arrive as a `passage` in `suggestedText` if the receiving app declares a panel accepting `text/plain`. Show an editable draft, preserve existing work and wait for an explicit save. The host delivers only approved text, up to 12,000 UTF-16 code units. It does not invoke a receiving action.


The handoff belongs to the panel document that first connects to the SDK.
Navigation within that panel ends the handoff. Choose the suggestion again to
share it with a new panel.

### Live panels under a Chat answer

The Beta 32 author kit (SDK 1.26) includes live Chat panels,
selection sharing and reviewed edits. Use the kit for your installed Cove
release. For older hosts that reject `views.chat`, provide a separate
package without that field.

A live panel uses the normal panel runtime and its existing permissions.
Saved inline views stay read-only.

| Desired behavior | Manifest | What the user can do |
| --- | --- | --- |
| Existing side panel | Keep the existing manifest | Open the panel or share the indicated source as before. |
| View in Chat | Set `views.panel`, `views.accepts: ["text/plain"]` and `views.chat: "view"` | Review the question and open an interactive panel without publishing summaries or editing from the composer. |
| Share a selection | Change `views.chat` to `"summary"` and request `chat.attach` | With the grant and per-card sharing enabled, maintain one removable draft source. |
| Edit the selection | Add the `chat.edit` action below and register it in the panel | Use **Edit in App** on a reviewed selection. Normal Send and Enter still go to Chat. |

A text panel with a compatible `chat.edit` action and the Chat grant already
opts into editing when `views.chat` is absent. An explicit `"view"` always
disables both live operations. A summary panel without the grant can still
open for viewing. These choices govern the Chat integration only. Opening a
panel can run App code with its existing permissions.

**Try a small reading planner.** Save these two files in an empty directory,
validate the directory with the matching `coveapp` and install it in Cove.
This example keeps its selection in the current document only.

`manifest.json`

```json
{
  "format": "cove.browser-app/1",
  "publisher": "example",
  "app": "reading-plan",
  "name": "Reading Plan",
  "version": "1.0.0",
  "entry": "index.html",
  "capabilities": ["chat.attach"],
  "views": {
    "panel": "index.html",
    "accepts": ["text/plain"],
    "chat": "summary",
    "suggestFor": ["Plan my reading for this week."]
  },
  "actions": [{
    "name": "chat.edit",
    "description": "Set a reading target from 1 to 50 chapters.",
    "inputSchema": {
      "type": "object",
      "properties": { "text": { "type": "string", "minLength": 1, "maxLength": 80 } },
      "required": ["text"],
      "additionalProperties": false
    }
  }]
}
```

`index.html`

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Reading Plan</title>
<script src="/cove-sdk.js"></script>
<h1>Reading Plan</h1>
<p id="request"></p>
<p id="target"></p>
<p id="status" role="status"></p>
<script type="module">
  await cove.ready;
  const source = cove.ui.getContext().suggestedText;
  const status = document.querySelector("#status");
  document.querySelector("#request").textContent = source?.text ?? "";
  let chapters = 2;
  let published;
  async function publish() {
    const label = chapters + (chapters === 1 ? " chapter" : " chapters");
    const summary = "Reading target: " + label;
    document.querySelector("#target").textContent = summary;
    if (source?.placement !== "chat" || !cove.supports?.("chat.updateReply")) {
      status.textContent = "Local preview only.";
      return false;
    }
    try {
      const { selectionId } = await cove.chat.updateReply(summary, label);
      published = { selectionId, chapters };
      status.textContent = "Review the target in Chat.";
      return true;
    } catch {
      status.textContent = "Sharing failed. Check the draft before sending.";
      return false;
    }
  }
  if (source?.placement === "chat" && cove.supports?.("chat.updateReply")) {
    cove.actions.register("chat.edit", async ({ text }, reviewed) => {
      if (!reviewed || reviewed.id !== published?.selectionId || chapters !== published.chapters) {
        await publish();
        return { text: "The target changed. Review it again." };
      }
      const match = /^(?:set )?([1-9]|[1-4][0-9]|50)(?: chapters?)?$/i.exec(text.trim());
      if (match) chapters = Number(match[1]);
      if (!await publish()) return { text: "Check the target in the panel." };
      return { text: match ? "Target updated." : "Unchanged. Enter 1 to 50 chapters." };
    });
  }
  await publish();
</script>
</html>
```

Each successful `updateReply` returns a document-scoped `selectionId`.
The SDK rejects a superseded edit before invoking its handler, including
when two publications have identical text. For a live `chat.edit`, the
second argument identifies the reviewed publication and includes its text
and optional label. Compare the ID and your own current state immediately
before mutation, including after any asynchronous work. Ordinary manual
actions have no reviewed selection. Keep these IDs in memory only.

1. With App suggestions enabled, submit `Open Reading Plan` in a normal
   single-model chat. Named launch works without a semantic match. An eligible
   intact question can also match locally through `suggestFor`. Suggestions
   can be suppressed. Search, comparisons, attachments, long requests and
   interactive answers may have no live option.
2. Choose **Open Reading Plan in chat** in the answer's App menu. Review the
   exact message and choose **Allow once in chat**. Only the first connected
   panel document gets `{ origin: "passage", placement: "chat", text }`.
   Account for missing context on the page, in the side panel or after reload.
3. With sharing enabled, type `Set 4 chapters` and click **Edit in Reading Plan**.
   The host requires one current selection, the matching copy and revision,
   one active model and no web search or other sources. Validate input in the
   App. Confirm consequential operations separately. The action result is a
   receipt. Republish after every edit, including a rejected or unchanged edit.
4. Review the new summary, then send a follow-up. Chat freezes the attached
   snapshot on submission. The original model answer remains visible alongside
   the attributed selection. Reopening history never starts the App automatically.

**Control editing per publication.** While a selection is awaiting review,
publish `await cove.chat.updateReply(summary, label, { editable: false })`.
The summary remains a removable Chat source. After confirmation publish again
with `{ editable: true }`, even if the text has not changed. Omit the label
with `undefined`. The default preserves existing edit-capable panels. This flag
can only narrow access. Older hosts may ignore the option, so the App must
still validate readiness inside its action handler.

Dispatch detaches the reviewed source. An unsuccessful edit leaves normal
Chat available without that source. Publish a fresh selection after checking
the actual state, including when a declined edit leaves it unchanged.
A receipt alone cannot replace the selection. Chat waits up to 10 seconds
for dispatch and 30 seconds after dispatch for a receipt. A missing receipt
does not prove the action failed. Check the App before repeating an edit.

**Limits and recovery.** Publish one nonempty line of at most 1,024 UTF-16
code units without controls, bidirectional controls or line separators. An
optional exact label must occur in that line and fit in 480 UTF-8 bytes.
An invalid label is ignored. Keep private records out of both fields.
Resolution means the draft is staged, with no model call. Serialize updates.
A removed source, changed App, replaced document or superseding publication
can invalidate a request. Check the visible state before retrying. Never
replay an unconfirmed edit automatically. Closing ends live updates, so
review or remove any remaining draft source separately.

Older strict manifest parsers reject the new `views.chat` field. For a
compatible side-panel package omit that field and the reserved edit action,
keep the ordinary panel path and feature-test methods after `cove.ready`.
Use the first verified supporting release as `min_host_version` when shipping
a package that requires this preview feature.

## Build and deliver

After dragging Cove to Applications, run this in each new Terminal session where
you want to use the bundled `coveapp` command. Adjust the path if you installed
Cove elsewhere.

```sh
export PATH="/Applications/Cove.app/Contents/MacOS:$PATH"
```

1. Describe the user's task with one concrete input, action and result. Choose the interaction they will repeat. Build it through cancellation, correction and reopening wherever those matter.
2. Tiny Notes is an SDK example. Give a new app its own identity and design its interface around its content. Declare only the permissions used by the workflow. Host method support, grants, installed models and per-use review are separate checks.
3. With terminal tools, run `coveapp validate APP_FOLDER`, then
   `coveapp dev APP_FOLDER` to inspect and repair the actual UI. `--simulate`
   explicitly enables simulated AI; `--model-endpoint LOOPBACK_URL` enables a
   real local compatible model with review. Simulation is not real-model proof.
   Use `--no-open --launch-file /private/path/launch.json` for automation. The CLI
   reports the private descriptor path; its `url` is a single-use launch link,
   never printed to shared logs. Reload the existing tab to reuse its session.
   Valid source edits reload automatically, preserving preview data. Invalid
   edits keep the last valid UI and report the error. Reload source also rereads
   files. Preview includes all theme tokens, a narrow-width control, a simulated
   Chat draft and manual actions using the real input/result validators. These
   controls never access real conversations; repeat installation checks in Cove.
4. Deliver the folder, or run `coveapp pack APP_FOLDER OUTPUT.coveapp`. A user of
   a browser AI can save the generated files into a folder and select that folder
   in Cove. They do not need Node, a build tool, ZIP renaming or a terminal.
5. In Cove, open Mini Apps, choose Import app/folder, review access and Install.
   Open the installed copy, complete the primary workflow and reload it. Check
   that work the user expects to keep is still available.
6. For a change, preserve publisher/app IDs and earlier migration steps, append
   needed migrations, and increase `version`. Import the new package and choose
   Update for the existing copy. Test that its previous data remains available.

## Load a compiled module

Build the App outside Cove. Package the generated JavaScript, any required
runtime files and local `.wasm` modules alongside the manifest and HTML.
The desktop host checks the module header, section and function boundaries
and declaration counts at import. It enables WebAssembly compilation only
for pages in releases that include a packaged module. The browser validates
instructions and types when it compiles the module. JavaScript string
evaluation and network access remain blocked. A package containing any `.wasm`
file runs on desktop only and is excluded from phone pairing, even when
it also has a JavaScript entry point.

Use a local ES module import to read the packaged bytes inside the sandbox.
For a file named `math.wasm` next to the entry page, the default export of
`await import(new URL("./math.wasm?cove-bytes", document.baseURI).href)`
is a Base64 string. Decode it with `Uint8Array.from(atob(encoded), c => c.charCodeAt(0))`
and pass the bytes and your runtime imports to `WebAssembly.instantiate`.
Use the page SDK for host calls. Existing grants and prompt review still apply.

Each function can declare up to 50,000 locals. Across all modules, the
package limit is 1,048,576 locals and 524,288 top-level section vector entries.

## Design for Chat and full-page use

Cove can open an installed copy in the right-hand Chat panel or at its stable
`/apps/INSTANCE_ID` page. Use the host's Open in new tab control for a fresh
Browser Session. Do not copy session credentials, open raw resource URLs, or
build your own workspace navigation. In Chat, type `@` to search installed copies
(up to five suggestions), or choose Mini Apps from Tools. Opening a copy alone
does not send its database or App instructions to a model.

Page and panel can share a responsive entry. Choose separate entries when the work on each surface calls for different controls. For reviewed records, declare `chat.attach`, point `assistant.guide` to your packaged guide and name a read-only action in `assistant.contextAction`. Package a `views.inline` entry for an interactive card. The installed copy needs the Chat grant for its review-and-attach flow.

### Choose the task for each surface

Start with one result that a person would want to revisit in Chat. Decide
what they can understand at a glance, what they can try without saving and
what needs the live App. Use the same names, units and rounding throughout.

| Surface | Design goal | Example for a recipe App |
| --- | --- | --- |
| Standalone page (`page`) | Give the full workflow room for browsing, editing, history and settings. Make saving and sharing separate actions. | Edit a recipe, save it for four people and choose what to share. |
| Chat panel (`panel`) | Put the current task first in one column. Keep the selection, edits and keyboard focus when the panel resizes. | Review a six-person variation alongside Chat and choose whether to save a copy. |
| Saved Chat card (host) | Make the result understandable before anyone opens the App. Include the subject, key value and units. | Show “Lentil soup”, “4 servings” and the original quantities. |
| Interactive card (`inline`) | Offer one quick, reversible interaction with the saved data. Move longer edits to the panel. | Try six servings locally. Closing the card leaves the original four-serving recipe intact. |

An inline entry is optional. If a summary answers the question, let Cove render
it. Add `views.inline` when exploration helps, such as comparing two quotes,
flipping a study card or scaling a recipe. Let Cove draw the card header and
open/close controls. Reserve space inside the card for the result and its actions.

See [saved card design](#design-a-saved-card), [SDK examples](#continue-from-a-card-in-the-panel)
and the [surface checklist](#test-the-complete-workflow) before shipping.

### Layout and Chat integration

- Start with a useful 320–480 px layout; let lists, cards and forms grow into a
  wider page. Use container/media queries, wrapping toolbars and flexible grids.
  Avoid fixed viewport widths, page-sized hero areas and nested scrolling boxes.
- Use Cove theme tokens. Provide labelled controls, visible keyboard focus,
  loading/empty/error states, and explicit save feedback. Support long user text.
- `cove.ui.getContext()` returns `{surface, width, height, readOnly, snapshot?, handoff?, speechPlayback?}`.
  `surface` is `panel`, `page` or the optional saved `inline` view; dimensions describe the available frame, not the browser window.
  Hosts with App-controlled speech report `speechPlayback` as `idle`, `playing`
  or `failed`.
  `cove.ui.onContextChange(listener)` observes changes and returns an unsubscribe
  function. The first event may arrive after App startup; layout must also work
  with ordinary CSS. `await cove.ui.requestExpand()` asks the host for more room
  and returns `{ok}`. It does not navigate or grant more access.
- Keep all user data in the instance's SQL store. Resizing or expanding a panel
  keeps the same App frame. Closing the panel can unload it; save durable work
  explicitly and recover it on reopening.
- Use `cove.chat.addToDraft(text)` or declared manual actions to share selected,
  bounded reference content. In a Chat panel the destination is the conversation
  that opened it; after switching conversations the user must reopen/rebind it.
  `addToDraft` and **Add selected to draft** in manual App actions create editable
  draft text. Separately, **Review App context** attaches a `.covecontext` source
  that users can preview or remove rather than edit as draft text. Submitted
  content is captured by the existing Generation lifecycle; later App edits do
  not rewrite a sent turn or its retry context. Never automatically export all
  App rows.

For apps that contribute reviewed records to Chat, ship an `agent.md` explaining domain terms, fields,
manual action input schemas and documented SDK usage. Declare `assistant.guide`
and a read-only context action so the user can preview and choose records with
`@App`. Cove includes this guide as reference material only after confirmation,
never as system instructions. This is not an executable MCP server; model-
initiated tools remain out of scope. Optional `views.inline` entries display the
saved selection in answers; see **App context for Chat and saved answer views**.

Give the app a square local PNG icon and set the manifest's `icon` to its package path.
After import, check the icon in **My apps**. Inspect the full page and narrow panel
in light and dark themes. Use Cove's CSS tokens and the SDK's `data-cove-theme`
attribute for custom colors. Switch themes during the main task and check that
edits and keyboard focus survive. Exercise the interaction with realistic content
and reduced motion. For apps that attach reviewed context, select the copy with
`@`, attach the chosen records and send the message. For an inline view, reopen
that answer after a live edit. Test updates against an existing copy.

## Minimal example

Create these two files at the root of a new folder. The example is a starting
point, not the required appearance for every App.

`manifest.json`:

```json
{
  "format": "cove.browser-app/1",
  "publisher": "my-tools",
  "app": "tiny-notes-basic",
  "name": "Tiny Notes",
  "description": "A quiet place for short notes.",
  "version": "1.0.1",
  "min_host_version": "0.1.0-beta.16",
  "entry": "index.html",
  "capabilities": ["chat.attach", "files.open", "files.save", "speech.speak"],
  "views": {"panel":"index.html","accepts":["text/plain"]},
  "actions": [
    {"name":"notes.list","description":"Choose notes to discuss","inputSchema":{"type":"object","properties":{},"additionalProperties":false}},
    {"name":"notes.add","description":"Save a note","inputSchema":{"type":"object","properties":{"text":{"type":"string","minLength":1,"maxLength":2000}},"required":["text"],"additionalProperties":false}}
  ]
}
```

`index.html`:

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Tiny Notes</title>
  <script src="/cove-sdk.js"></script>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: clamp(12px, 4vw, 24px); font: 15px system-ui;
      background: var(--cove-bg, #faf9f5); color: var(--cove-text, #252820); }
    main { max-width: 640px; margin: auto; }
    button:focus-visible, textarea:focus-visible { outline: 2px solid var(--cove-accent, #437454); outline-offset: 2px; }
    textarea { width: 100%; min-height: 80px; padding: 12px; font: inherit; }
    button { padding: 10px 16px; margin-top: 10px; cursor: pointer; }
    li { padding: 12px 0; white-space: pre-wrap; }
    #status { color: var(--cove-muted, #62695b); }
  </style>
</head>
<body><main>
  <h1>Tiny Notes</h1><p>Keep a thought, then bring it to Chat when needed.</p>
  <label for="text">Your note</label><textarea id="text" maxlength="2000"></textarea>
  <button id="save" disabled>Save note</button>
  <button id="refresh" hidden>Refresh notes</button>
  <button id="import" hidden>Import text</button>
  <button id="export" hidden>Export notes</button>
  <button id="stop-reading" hidden>Stop reading</button>
  <p id="status" role="status">Opening your notes…</p><ul id="notes"></ul>
</main><script>
  const input = document.getElementById('text');
  const status = document.getElementById('status');
  const refreshButton = document.getElementById('refresh');
  async function listNotes() {
    return cove.sql.query('SELECT id,text FROM notes ORDER BY id DESC LIMIT 16');
  }
  async function render() {
    const notes = await listNotes();
    const list = document.getElementById('notes'); list.replaceChildren();
    for (const note of notes) {
      const item = document.createElement('li');
      const text = document.createElement('span'); text.textContent = note.text;
      const attach = document.createElement('button'); attach.textContent = 'Add to Chat';
      attach.onclick = () => cove.chat.addToDraft(note.text).catch(showError);
      const remove = document.createElement('button'); remove.textContent = 'Remove';
      remove.onclick = async () => {
        try {
          if (!cove.supports?.('ui.confirm')) throw new Error('Update Cove to use host confirmations.');
          const {confirmed} = await cove.ui.confirm({title:'Remove note?',message:'This note will be removed from your notebook.'});
          if (confirmed) { await cove.sql.execute('DELETE FROM notes WHERE id = ?', [note.id]); await render(); }
        } catch(error) { showError(error); }
      };
      item.append(text, document.createElement('br'), attach, remove);
      if (cove.supports?.('speech.speak')) {
        const read = document.createElement('button'); read.textContent = 'Read aloud';
        read.onclick = () => cove.speech.speak({text:note.text,language:'en-US'}).catch(showError);
        item.append(read);
      }
      list.append(item);
    }
  }
  function showError(error) { status.textContent = error.message; }
  async function refreshSavedNotes(message = 'Saved.') {
    try {
      await render();
      refreshButton.hidden = true;
      status.textContent = message;
    } catch {
      refreshButton.hidden = false;
      status.textContent = 'Note saved. Refresh the list to see the latest notes.';
    }
  }
  refreshButton.onclick = () => refreshSavedNotes('Notes refreshed.');
  // Each entry point remembers only writes whose outcome is still unknown.
  function createNoteSaver() {
    const unconfirmed = [];
    return async ({text}) => {
      text = text.trim();
      if (!text || [...text].length > 2000) throw new Error('Enter a note of 1 to 2000 characters.');
      // Claim a retry before awaiting SQL so concurrent calls get separate IDs.
      const retry = unconfirmed.findIndex(note => note.text === text);
      const submission = retry === -1
        ? {text, id:crypto.randomUUID()}
        : unconfirmed.splice(retry, 1)[0];
      try {
        await cove.sql.execute(
          'INSERT INTO notes(text,save_id) VALUES (?,?) ON CONFLICT(save_id) DO NOTHING',
          [text, submission.id]
        );
      } catch (error) {
        unconfirmed.push(submission);
        throw error;
      }
      await refreshSavedNotes();
      return {text: 'Note saved.'};
    };
  }
  (async () => {
    await cove.ready;
    await cove.sql.migrate([
      [{sql:'CREATE TABLE notes(id INTEGER PRIMARY KEY,text TEXT NOT NULL)'}],
      [{sql:'ALTER TABLE notes ADD COLUMN save_id TEXT'}, {sql:'CREATE UNIQUE INDEX notes_save_id ON notes(save_id)'}]
    ]);
    cove.actions.register('notes.list', async () => {
      const items = [];
      for (const note of await listNotes()) {
        const item = {label:note.text.slice(0,70),content:note.text};
        if (new TextEncoder().encode(JSON.stringify({items:[...items,item]})).length > 60*1024) break;
        items.push(item);
      }
      return {items};
    });
    cove.actions.register('notes.add', createNoteSaver());
    await render(); document.getElementById('save').disabled = false;
    for (const [id, method] of [['import','files.open'], ['export','files.save'], ['stop-reading','speech.stop']])
      document.getElementById(id).hidden = !cove.supports?.(method);
    const source = cove.ui?.getContext?.()?.suggestedText;
    if (source && !input.value && source.text.length <= input.maxLength) replaceDraft(source.text);
    status.textContent = source?.text.length > input.maxLength
      ? 'This text exceeds the 2,000 character limit. Shorten it in the transfer preview.'
      : 'Ready.';
  })().catch(showError);
  const saveButton = document.getElementById('save');
  const saveEditorNote = createNoteSaver();
  let draftRevision = 0;
  input.oninput = () => { draftRevision++; };
  function replaceDraft(text) {
    input.value = text;
    draftRevision++;
  }
  saveButton.onclick = async () => {
    if (saveButton.disabled || !input.value.trim()) return;
    saveButton.disabled = true;
    const submittedRevision = draftRevision;
    try {
      await saveEditorNote({text:input.value});
      if (draftRevision === submittedRevision) replaceDraft('');
    } catch(error) { showError(error); }
    finally { saveButton.disabled = false; }
  };
  document.getElementById('import').onclick = async () => {
    try {
      const file = await cove.files.open();
      if (!file) return;
      if ([...file.text].length > 2000) throw new Error('This note supports up to 2000 characters. Shorten the file first.');
      replaceDraft(file.text); status.textContent = 'Imported into the editor. Review it, then save.';
    } catch(error) { showError(error); }
  };
  document.getElementById('export').onclick = async () => {
    try { await cove.files.save({name:'notes.txt',text:(await listNotes()).map(note=>note.text).join('\n\n')}); }
    catch(error) { showError(error); }
  };
  document.getElementById('stop-reading').onclick = () => cove.speech.stop().catch(showError);
</script></body></html>
```

While the view is open, the editor and the manual Chat action each remember their own unacknowledged writes. To retry one, submit the same trimmed text through the same entry point, even after saving other notes. Once confirmed, saving that text again creates another note. Concurrent submissions each claim their own save ID. If you reopen the view after an uncertain write, check the saved list before submitting again.

Typing or importing a new draft during a save keeps it in the editor, even when its text matches the submitted note. **Refresh notes** reloads the list after a confirmed write. The second migration leaves earlier notes intact.

## SDK essentials

Cove supplies `/cove-sdk.js`. Never copy session credentials or Provider Keys
into an App. Use local files instead of CDN scripts, fonts, styles or remote
images. Inline code/styles and local modules are supported; evaluation from
strings and direct app network calls are blocked. To read a public webpage on beta.18, use the reviewed host method `cove.web.readPage`. `localStorage` and IndexedDB are
not the App's persistence contract in this opaque-origin sandbox.

- `await cove.sql.query(sql, params)` returns an array of row objects. Use unique
  column aliases in joins. Parameter values are strings, numbers, booleans/null.
- `await cove.sql.execute(sql, params)` returns `{changes,lastInsertId}`.
- `await cove.sql.transaction([{sql,params}, ...])` executes a bounded atomic
  batch. Never send BEGIN/COMMIT, PRAGMA, ATTACH or VACUUM yourself.
- `await cove.sql.migrate([step1, step2, ...])` runs missing steps atomically.
  Each step is an array of `{sql,params}`. Steps are immutable and append-only.
  Call it before rendering editable UI or registering actions. Returns the
  resulting integer schema version. Cove records SHA-256 digests of each step's
  SQL and normalized parameters in host-reserved `_cove_` metadata. Changing an
  applied step fails with its step number; restore that step and append a new
  one. Metadata commits and travels in backups with the database. Experimental
  databases created before checksum tracking cannot be verified: startup refuses
  them without erasing data; keep an export and create a fresh copy for testing.
  No JavaScript callbacks or async work run inside a SQL transaction.
- `await cove.ai.generate(prompt)` returns final text; requires `ai.generate`.
  The user selects the model in Cove. Calls may require trusted review. Trigger
  AI from an explicit user control, show progress/errors, allow cancel through
  `cove.ai.cancel()`, and let users review/edit output before saving. Do not ask
  for a Key, contact a Provider directly, or silently replace the selected model.
- On hosts that advertise `cove.supports("ai.generateLocal")`, use
  `await cove.ai.generateLocal(prompt)` for generation restricted to Cove's
  managed on-device language models. It uses the same `ai.generate` grant.
  Select an on-device model in the App's settings or as the first Chat target.
  External destinations are rejected before review or admission. Author preview
  supports the explicitly configured loopback model or labelled simulation.

- `await cove.chat.addToDraft(text)` requires `chat.attach`. It appends reference
  text, never sends it. From Chat, the target is the opening composer; standalone
  Apps use global New chat. Limit each addition to 16 KiB of UTF-8 text.
- `cove.actions.register(name, handler)` exposes a declared handler to the manual
  Chat picker. Reuse the handler from App buttons. Return `{text:"..."}` or
  `{items:[{label:"...",detail:"optional",content:"selected reference text"}]}`.
  Results have at most 100 items and 64 KiB of UTF-8 JSON, plus the advertised
  budget for optional local thumbnails. Cove renders plain
  text/checkboxes, not arbitrary JSON or your App UI. No action chains or model
  tool calling in this version.

### Local image tools (Cove 0.1.0-beta.17, SDK 1.3)

Declare `images.recognize` and/or `images.generate` in the manifest and set
`"min_host_version": "0.1.0-beta.17"`. Each capability has its own grant.
The installed App's page and panel support these methods. Check availability after
`await cove.ready`. Saved inline views and the standalone `coveapp dev` preview
do not provide the Mac model runtime. Use an installed copy to test inference.

| SDK call | What the user reviews | Result |
| --- | --- | --- |
| `cove.images.recognize({prompt})` | A local vision model, a PNG they choose (up to 4 MiB), and the answer | `{text}` after **Share answer**, or `null` on cancel |
| `cove.images.generate({prompt})` | A local text-to-image model and its preview | `{mimeType:"image/png", dataUrl, width, height}` with native PNG dimensions after **Use this image**, or `null` on cancel |
| `cove.images.generatePixel({prompt})` (SDK 1.11) | **Generate and remember** for a local pixel model on first use | A native 16 × 16, 32 × 32 or 128 × 128 PNG, or `null` on cancel. Later calls use the approved model directly. |

`generatePixel` uses the `images.generate` grant. Check
`cove.supports("images.generatePixel")` before use. Call
`cove.images.clearPixelModel()` to revoke the copy's saved model choice.
SDK 1.12 accepts an optional Cove catalog `model` ID. For example,
`cove.images.generatePixel({prompt, model: "pixel-party-xl"})` offers that
model in the review and requires approval if the copy saved a different
model. The requested model must be installed and ready in Discover.

Both calls take one text prompt of up to 1,000 Unicode characters. The host
opens Discover when the user asks to install a compatible model. Installation
requires a separate user action. The recognition input stays in Cove and the
inference exchange is transient. The App decides how to use the approved result.
An image review expires after ten minutes. The frame's 30-second action timeout
pauses while Cove displays the review and resumes with the remaining time when
it closes. Closing the App cancels pending work.

```js
await cove.ready;
if (cove.supports?.("images.recognize")) {
  const answer = await cove.images.recognize({prompt: "What is written on the sign?"});
  if (answer) caption.textContent = answer.text;
}
if (cove.supports?.("images.generate")) {
  const image = await cove.images.generate({prompt: "A sailboat in blue watercolor"});
  if (image) illustration.src = image.dataUrl;
}
```

The [Local Images example](browser-app-examples/local-images/) can be imported
as a folder or packed with `coveapp pack docs/browser-app-examples/local-images Local-Images.coveapp`.

### Local file processing

Cove beta.18 includes these SDK 1.5 methods in the live page and panel.
Declare the corresponding manifest permission, ask the user to grant it in App
settings, and check `cove.supports(method)` before offering the action.

| Call | Permission | Approved result |
| --- | --- | --- |
| `cove.speech.transcribe()` | `speech.transcribe` | `{text}` from an audio file or recording |
| `cove.images.extractText()` | `images.extractText` | `{text}` from a PDF or image |
| `cove.images.removeBackground()` | `images.removeBackground` | `{mimeType: "image/png", dataUrl}` |

The host chooses the input and uses the installed local model. The App receives
the approved result after the user reviews it, or `null` if they cancel.
Only show or save the result after checking for `null`. These calls take no
arguments. They require the installed host and are unavailable in saved inline
views and standalone author preview.

### Compose local tools (SDK 1.23)

Beta 28 includes ten optional methods in `cove.local`. Set `min_host_version`
to `0.1.0-beta.28` if your App needs these methods.
The published beta.27 SDK predates these methods and its manifest parser
does not accept the new grants. Wait for `cove.ready` and check
`cove.supports("local.table")` for each method you use. Support describes
the host surface. Grants, runtime availability and installed weights are
separate checks. Declare only the capabilities in your workflow.

Import [Local Studio](browser-app-examples/local-studio/) as a folder to
try page, audio, photo and passage workflows. The example also ships in
the Beta 28 author kit. Its state lives in the open view.

Each call opens one review in the active Mac page or panel. Cove can offer
a missing download. The user chooses Run locally and inspects or edits
the result before sharing it. Cancellation resolves to `null`. Handle
rejections for unavailable methods, denied grants, invalid inputs, expiry,
navigation and settings changes. Await each review before starting the
next. The host accepts one outstanding review at a time. Review expires
after ten minutes. Saved views and phone clients lack these methods.

| Capability and SDK method | Input options | Approved result |
| --- | --- | --- |
| `local.orient` | `image?` | PNG, width, height and `angle` applied counterclockwise in degrees |
| `local.unwarp` | `image?` | Flattened PNG, width and height |
| `local.layout` | `image?`, `readText?` | Width, height and ordered `regions` with label, box, score and optional text |
| `local.table` | `image?`, `readText?` | Width, height and `cells` with zero-based row and column, rowSpan, columnSpan, box and text |
| `local.cutout` | `image?`, `points?` | Transparent PNG, width and height |
| `local.depth` | `image?` | Relative grayscale depth PNG, width and height |
| `local.embed` | `image?` or `query?` | A normalized 768-value `vector` for one image or short description |
| `local.denoise` | `audio?` | Mono 16 kHz PCM WAV |
| `local.segments` | `audio?`, `transcribe?` | `segments` with start and end in seconds, plus optional text |
| `local.rerank` | `query`, `passages` | `ranking` with original zero-based index and descending relevance score |

All PNG and WAV results carry a `dataUrl`. Supply this string to a compatible
method to reuse the result. Omitting media opens a host picker. Neither a
filesystem path nor an HTTP URL is valid. The picker accepts PNG and JPEG
up to 4 MiB and 16 megapixels. The four page tools also accept a single
page selected by the user from a PDF up to 4 MiB and 50 pages. An App
can supply a base64 `image/png` or `image/jpeg` data URL. PNGs up to
17 MiB with both sides at most 2,048 pixels allow lossless handoff between
steps. Audio data URLs accept `audio/wav`, `audio/mpeg`, `audio/mp4` and
`audio/flac` up to 16 MiB and five minutes.

Boxes are `[left, top, right, bottom]` normalized to the current input,
with the origin at top left. Rotated or flattened pages have their own
coordinate space. Cutout points are `{x, y, exclude?}` in the same units.
Start with a foreground point and use up to 16 points. The user can
refine them in Cove. With `readText: true` Cove offers PP-OCRv6 Small.
Empty cell text and missing region text are valid. With `transcribe: true`
the user can select an installed speech recognizer. Speech intervals are
approximate and do not identify speakers. Both text options are off by
default and the user can decline them.

Beta 30 also offers word timing in `local.segments` on
macOS 26 or later with a supported Speech language already installed.
The user chooses the recognizer and language in Cove and can replay
or correct text before sharing it. The App receives the same reviewed
`segments` structure. Expect intervals of varying lengths. A recognizer
can group words together or return no words. Sharing an empty result
returns `{segments: []}`. Canceling the review returns `null`. Word text
can include leading or trailing whitespace that separates adjacent words.
Never assume a timestamp marks a safe cut. Keep playback and manual
confirmation available.

Use one to twenty non-empty passages up to 1,024 characters each and a
query up to 400 characters. SigLIP descriptions use up to 64 tokens.
Compare visual vectors with a dot product. Treat scores as ordering hints.
The App receives only the approved result. Display extracted text as text
and treat transcripts and vectors as sensitive when deciding what to save.

For example, declare `["local.orient", "local.table"]` in `capabilities`.
Call this function from a visible App button and handle any rejection.

```js
async function readTable() {
  await cove.ready;
  if (!["local.orient", "local.table"].every(name => cove.supports(name))) {
    throw new Error("Open the App on a Mac with local page tools.");
  }
  const page = await cove.local.orient();
  if (!page) return null;
  const table = await cove.local.table({image: page.dataUrl, readText: true});
  return table?.cells ?? null;
}
```

With `local.denoise` and `local.segments` granted, a voice memo follows the
same pattern. A later `local.rerank` request can use reviewed transcript
strings as passages.

```js
async function transcribeMemo() {
  const clean = await cove.local.denoise();
  if (!clean) return null;
  const speech = await cove.local.segments({audio: clean.dataUrl, transcribe: true});
  return speech?.segments ?? null;
}
```

### Live camera looks

Check both the method and the current context. Compatible Mac and paired
phone hosts accept the same numeric look. Older phone pages accept only
the single-photo form.

```js
await cove.ready;
capture.onclick = async () => {
  if (!cove.supports("camera.capture")) return showImport();
  const {cameraLooks} = cove.ui.getContext();
  try {
    const result = await cove.camera.capture(cameraLooks ? {
      count: 3, timerSeconds: 3, highResolution: true,
      look: {saturation: 85, warmth: 12, grain: 8}
    } : {count: 1});
    if (result) develop(result.photos, result.look);
  } catch {
    showMessage("Check camera access or try one photo.");
  }
};
```

The preview uses simulated exposure and white balance and a digital
crop. The App receives uncropped, unfiltered JPEGs and the final
`result.look` settings, including any adjustments made by the user.
Apply the settings in the App to render a print. No live frames,
camera identifiers or scripts cross between the App and the preview.
Use a look separately from face masks, portrait levels, backdrops and
animated effects.

All fields of `look` are optional finite numbers. The neutral values are
100 for saturation, 1 for zoom and 0 for everything else.

| Control | Range |
| --- | --- |
| `saturation` | 0 to 300 |
| `contrast` | −100 to 150 |
| `warmth` | −120 to 120 |
| `grain` | 0 to 160 |
| `vignette` | 0 to 120 |
| `fade` | 0 to 100 |
| `exposure` | −4 to 4 EV |
| `zoom` | 1 to 5 |

`timerSeconds` sets the delay before the first exposure to 0, 3 or
10 seconds. Without it, the Mac uses the sequence interval and the
phone takes the first shot immediately. With `highResolution: true`,
each image may be up to 4096 pixels on its longest edge and 4 MiB
before base64, depending on the camera.

On Mac, **Open camera** opens the live preview for a look. **Start**
takes the sequence and returns the photos automatically. On phone the
user reviews one or three photos and shares the whole set at once.
Three photos require a live camera. A picker is available only for one
photo. The App should offer a single-photo fallback on the next tap.

### Align a previous exposure

An installed App can offer an onion skin for stop motion. Render the previous
exposure to a small local canvas before the camera tap. Preserve the film's
aspect ratio. Both dimensions must be whole numbers from 1 to 640. Supply
a complete RGBA `Uint8ClampedArray` with four bytes per pixel and an integer
opacity of 1 to 90 percent. The host accepts no reference URLs.

```js
capture.onclick = async () => {
  if (!cove.supports("camera.capture")) return showImport();
  const options = {count: 1};
  if (previous && cove.ui.getContext().cameraReference === true) {
    const {width, height} = previous;
    const pixels = previous.getContext("2d").getImageData(0, 0, width, height).data;
    options.reference = {width, height, pixels, opacity: 32};
  }
  const result = await cove.camera.capture(options);
  if (result) reviewAlignment(result.photos[0]);
};
```

The host centers the reference inside the live picture and lets the user
hide it before shooting. On Mac, **Open camera** starts the preview, then
**Start** begins the sequence. On a paired phone, the existing review
still precedes sharing. The reference stays off system pickers, captured
images and saved media. Only use it when the current context advertises
`cameraReference`. Phones with only a system photo picker omit the flag.
The reference can accompany a look. Use portrait effects
and animated effects in a separate session.

### One photo on a paired phone

SDK 1.23 and a compatible pairing page support
one still per tap. Declare `camera.capture`, grant it to the installed
copy, then check **Phone camera** when pairing. The user reviews one
camera or picker photo in the trusted page before sharing. Camera access
works independently of model and database permissions.

```js
await cove.ready;
cove.ui.onContextChange(context => {
  takeOne.hidden = !context.phone || !cove.supports("camera.capture");
});
takeOne.onclick = async () => {
  try {
    const result = await cove.camera.capture({count: 1});
    if (result) showPreview(result.photos[0]);
  } catch {
    showMessage("Check the connection and phone camera permission.");
  }
};
```

Call from a tap in the active page. For compatibility with all supporting
phone pages, omit options or pass only `{count: 1}`.
The result is `null` on cancellation or a single JPEG in `photos` with
`dataUrl`, `mimeType`, `width` and `height`. Each still is at most 1 MiB
before base64 encoding and 1600 pixels on its longest side. Timeout or
interruption can reject the request. Never retry it automatically.

Sharing hands the image to your App on the phone. Explain any further
use and offer a separate save action. Phone SQL limits each batch to
256 KiB including SQL and parameters, each query result to 256 KiB and
the copy's database to 16 MiB. Keep IDs and metadata in SQL and save
photo bytes separately. An edit-only grant excludes `REPLACE` in
statements and table definitions.

### Photo storage and export

Check support for each method after `await cove.ready`. An installed
copy has a private library of up to 4096 JPEG or PNG files and 512 MiB
on the Mac. Each original may be up to 24 MiB before base64 and 50
megapixels. Developer preview has its own library. A paired page can
read photos for its approved copy. Saving to the Mac requires the
channel's editing grant. Never upload a camera result automatically.

```js
// Run from the user's Save to Mac action after migrating the database.
async function keepPhoto(dataUrl) {
  if (!cove.supports("media.put")) return showReadOnlyNotice();
  const {id} = await cove.media.put({dataUrl});
  await cove.sql.execute("INSERT INTO shots(photo) VALUES(?)", [id]);
  return id;
}
```

| Method | Result |
| --- | --- |
| `cove.media.usage()` | `{used,limit,count}`. Sizes are in bytes. |
| `cove.media.put({dataUrl})` | `{id,bytes,used,limit,count}`. Identical bytes reuse an ID. |
| `cove.media.get({id})` | `{dataUrl}` or `null` if the photo is missing. |
| `cove.media.remove({id})` | `{removed:boolean}`. Mac only. Remove after deleting the last reference. |

Save photos sequentially. The SDK chunks transfer automatically. On
interruption, check the saved state before retrying. SQL edits commit
separately. Database backups omit photo bytes. Upgrades and database
restores leave the library in place. Deleting the copy removes all its
photos. Handle missing files when someone restores a database elsewhere.

To export from an installed copy, declare and grant `files.save`. Check
`cove.supports("media.export")` and request export from a user action.
The trusted page asks the user before downloading or sharing. Supply a
plain filename with a matching extension and base64 data URL. A single
JPEG, PNG, PDF, MP4 or WebM can be up to 32 MiB. For a rendered video,
use `video/mp4` or `video/webm` without codec parameters and standard
padded base64. Export a complete file after rendering finishes. The host
checks the container structure without decoding the video or testing playback.
MP4 needs a supported file type, movie metadata and media data. WebM needs a
WebM document type and a nonempty segment.

### Check export formats

Both phone pairing modes use the same runtime. Installed Macs and hosted
pages can update at different times. After `cove.ready`, check the current
surface for each format before rendering a video. SDK 1.26 adds the local
`cove.media.supportsExport(mimeType)` query. Earlier SDKs can read the list
when a newer phone page sends it.

```js
function canExport(type) {
  const context = cove.ui.getContext();
  if (context.phone && !context.connected) return false;
  return cove.media?.supportsExport?.(type) ??
    (cove.supports("media.export") && context.mediaExportFormats?.includes(type) === true);
}
await cove.ready;
const canSaveMP4 = canExport("video/mp4");
const canSaveWebM = canExport("video/webm");
```

The optional `mediaExportFormats` list contains bare MIME types such as
`image/jpeg`, `image/png`, `application/pdf`, `application/zip`, `video/mp4`
and `video/webm`. Refresh the controls on `cove.ui.onContextChange`.
An absent list leaves format support unknown. Offer still frames on older
hosts with `media.export`. Check browser encoder support separately.
Video export does not grant camera access or add videos to the photo library.
A ZIP can contain 1 to 36 named
JPEG or PNG photos up to 32 MiB each and 96 MiB total. Each name must
be unique and at most 180 UTF-8 bytes. The SDK creates the archive.

```js
const shot = {name: "Print.jpg", dataUrl};
const {downloaded} = await cove.media.export(shot);
// For a separate batch action, use the same file shape for each photo.
const exportAlbum = files => cove.media.export({name: "Roll.zip", files});
```

In a [native Mac window](#save-results), `downloaded: true` confirms that
Cove saved the file. Browser or phone hosts report that the export started.
Cancellation returns `{downloaded:false}`. A permission change or interruption
can reject the request. If the phone review ends while a system share is pending,
the outcome is unknown. Ask the user to check the destination before
retrying and never repeat the export automatically.

### Foreground camera (SDK 1.22)

Set `min_host_version` to `0.1.0-beta.27` or later for camera packages.
Beta 26 and earlier installers reject manifests containing `camera.capture`.
Declare it in `capabilities` and ask the user to grant it to this installed
copy. Check support after `cove.ready` and offer manual photo import for
unsupported surfaces. Standalone author preview and saved inline views
cannot start a session. The following sequence options apply on Mac only.

```js
await cove.ready;
const supported = !cove.ui.getContext().phone && cove.supports?.("camera.capture");
takeFour.hidden = !supported;
takeFour.onclick = async () => {
  try {
    const result = await cove.camera.capture({
      count: 4, intervalMs: 3000, mirror: true,
      cues: ["Look at the lens", "Smile", "Strike a pose", "One more"]
    });
    if (result) renderStrip(result.photos.map(photo => photo.dataUrl));
  } catch {
    showMessage("Check camera access or import photos.");
  }
};
```

Call from a direct click in an active installed page or panel. Cove displays
the App name, sequence details and automatic delivery terms. Start opens the
camera and runs the series without any further photo selection. A platform
permission prompt may appear. The host keeps the microphone off and closes
the preview after capture. Cancel returns `null` without partial photos.
Permission failures, timeouts or device errors can reject the request.
Wait for a fresh click before retrying.

Options are optional. `count` accepts 1 to 4 (default 1), `intervalMs`
accepts integers from 0 to 10000 (default 3000, effective minimum 900),
and `mirror` defaults to false. Mirroring affects both preview and photos.
`cues` accepts up to four single-line hints of up to 64 characters each.
The host review and capture expire after 115 seconds in total.
Success returns `{photos: [{dataUrl, mimeType, width, height}, ...]}` in
shutter order. Each image is a JPEG data URL, at most 1 MiB before base64
encoding and 1600 pixels on its longest side. No live stream is shared.
Explain any further storage or sharing in the App.

SDK 1.20 adds three optional capture settings. Omit them on the SDK 1.19
preview, which rejects unknown arguments. `sound: false` silences camera
sound effects. To request spoken cues, declare `speech.speak` alongside
`camera.capture`, provide short `cues` in the selected language and pass
`voiceLanguage` as `"zh-CN"`, `"ja-JP"` or `"en-US"`. Use at least three seconds
between shots so a short cue can finish. Users can mute guidance separately.
Without the additional grant or a matching local voice, visual guidance
and capture remain available. The device voice runs in the host.

The `effect` option draws decorations over the preview. Choose `none`,
`sakura`, `hearts`, `sparkle`, `bubbles`, `confetti`, `film`, `rainbow` or
`snow`. Each JPEG retains the clean image. Apply decorations to a copy
when the user wants them in an export.

SDK 1.21 adds two optional settings. Omit them when targeting older hosts.

- Set `faceMasks` to a pair of integers for live, on-device face effects.
  The first mask applies to a single participant or the left participant
  in a pair. The second applies to the right participant. Set either mask
  to zero to clear it. Combine cat ears (1) or rabbit ears (2) with
  blush (4) and sunglasses (8) by adding the values. For example,
  `faceMasks: [5, 14]` adds blush to both faces, with cat ears on the
  left and rabbit ears and sunglasses on the right. Tracking is positional
  and can change sides when people move past one another. The camera
  returns only clean JPEGs. An App can render its own effects locally on
  those photos. It receives no tracking data from Cove.
- With `voiceLanguage`, set `voiceEngine` to `"device"` (default) or
  `"local"`. The latter prefers a compatible speech model already installed
  in Cove. Users can change the voice or turn it off in the review dialog.
  Installed choices stay in the host. Only after Start and speech approval
  may bounded text cues go to the Local Service for on-device synthesis.
  No camera images go to speech inference. For a missing or late model,
  Cove can use a device voice after rechecking permissions and the saved
  speech volume. Muted or denied guidance stays silent. No model is
  downloaded during capture.

SDK 1.22 adds optional local portrait editing. Omit both fields on older hosts.

- `beauty: [[33, 22, 17, 18], [0, 0, 0, 0]]` applies light smoothing,
  brightening, slimming and eye enlargement to the left or single face.
  The second row applies to the right face. Use integers from 0 to 100.
  Supplying these settings enables **Adjust first**. This opens the camera
  for up to 40 seconds. Only **Start** begins the sequence. After this
  adjustment step the result includes the selected `beauty` arrays. Use
  the requested values when the user skips the adjustment step.
- `backdrop` takes the `data` of a 960 by 640 RGBA canvas ImageData
  with a dedicated Uint8ClampedArray buffer. Use packaged artwork.
  The host performs local person segmentation. The background is a
  preview effect. It does not redact the captured photos. With a backdrop,
  `widePortrait: true` leaves more room above and beside the subject.

The original stills include the real background. Explain this to users.
Apply the selected effects locally to copies for export. Neither the
original photographs nor the segmentation masks go to the Local Service
during camera capture.

### Original audio import and WAV export (SDK 1.24)

Use these methods from the **installed Mac page or panel**. Saved inline views,
paired phones and `coveapp dev` omit them. After `await cove.ready`, check
`cove.supports("audio.open")` and `cove.supports("audio.save")` separately.
Availability describes the host surface. Each call also requires the
installed copy's current grant and a user action in a Cove dialog.

| Method | Manifest capability | Result |
| --- | --- | --- |
| `cove.audio.open()` | `audio.open` | `{name, mime, bytes: ArrayBuffer}` or `null` on cancel |
| `cove.audio.save({name, bytes})` | `files.save` | `{downloaded: boolean}`, false on cancel |

Open accepts one WAV, MP3, M4A or FLAC recording up to 64 MiB. The App receives
its basename, MIME type (`audio/wav`, `audio/mpeg`, `audio/mp4` or `audio/flac`)
and original file bytes. The App handles decoding and codec support. The
bridge passes the bytes locally without uploading them to Local Service,
starting a model or transcribing the audio. `files.open` covers text only.
Use `local.denoise` separately when the user requests a processed copy.

Save accepts an `ArrayBuffer` containing a complete RIFF/WAVE file up to
128 MiB with the standard 44-byte header, a 16-byte PCM format chunk and one
nonempty data chunk. Use signed little-endian 16-bit samples, mono or
interleaved stereo at 8,000–96,000 Hz, and a plain `.wav` filename up to
180 UTF-8 bytes. Pass the exact encoded buffer, for example
`await cove.audio.save({name: "Edit.wav", bytes: await wavBlob.arrayBuffer()})`.
Cove checks the header, frame lengths and name before review.
WAV exports follow the same [save results](#save-results) as text and media.
Keep the current edit intact if the call rejects or the user cancels.

### Save results

After `await cove.ready`, check `cove.ui.getContext().nativeFileDialogs`.
When it is true, `files.save`, `audio.save` and `media.export` share a
ten-minute limit from dispatch through the Mac save sheet. Cove returns
`{downloaded: true}` after moving the file to the chosen location and
`{downloaded: false}` on confirmed cancellation. The path stays private.
If the destination changes during the download, the user must confirm it again.
If the result is unconfirmed, ask the user to check the destination before
retrying. Never repeat a save automatically.

In a browser, `downloaded: true` means the download started. The browser
controls the destination and completion.

### Optional foreground host tools (SDK 1.2)

These methods are available from Cove 0.1.0-beta.16. Check
`cove.supports?.(method)` after `await cove.ready` and offer an in-App fallback
or an update notice when it returns a falsy value. The optional call also
handles hosts that lack `supports`. File access and speech each require a
declared capability and a grant from the user.

| Method | Manifest capability | Result |
| --- | --- | --- |
| `cove.ui.confirm({title,message})` | None | `{confirmed:boolean}` |
| `cove.ui.toast(message)` | None | `{ok:true}` |
| `cove.files.open()` | `files.open` | `{name,text}` or `null` on cancel |
| `cove.files.save({name,text})` | `files.save` | `{downloaded:boolean}` |
| `cove.speech.speak({text,language,rate?})` | `speech.speak` | `{started:boolean}` |
| `cove.speech.stop()` | `speech.speak` | `{stopped:true}` |

Confirmations show the requesting App name. Cancel is the default. Titles are
at most 160 UTF-8 bytes, confirmation messages 4 KiB and notices 512 bytes.
Notices last five seconds and are rate limited to one every two seconds per
frame. Use them for occasional feedback, not progress updates or persistent UI.

Text file operations open a trusted Cove dialog. The user selects a file or clicks
Download there; the App cannot choose a path or silently read a directory.
Only `.txt`, `.md`, `.csv`, `.tsv` and `.json` UTF-8 files up to **1 MiB** are
supported. Binary/NUL-containing and invalid UTF-8 input is rejected. `open()`
returns the basename and text, preserving any leading UTF-8 byte-order mark.
Export requires a plain filename with one of those extensions. See
[save results](#save-results) for the meaning of `downloaded`. Review imported
text in the App before storing it or sending it to Chat.

Speech opens a host review with a Start reading button and uses only voices the
browser identifies as local. Use explicit language tags such as `ja-JP`, `en-US`
or `zh-CN`, text up to 16 KiB and an optional rate from 0.5 to 2 (default 1).
There is no remote voice fallback. A missing device voice produces an actionable
error; do not claim every Mac has Japanese speech installed. This API uses device
voices, not Cove's separately managed speech-model settings. `started:true` means
the browser signaled that playback began. If the browser fails to start playback,
the call rejects. Cove supplies a compact Stop button by default. From beta.17,
hosts that report `speechPlayback` in `cove.ui.getContext()` also accept `controls: "app"` in
`speech.speak`. Use this option when the invoking button can stop the active
reading with `speech.stop()`. Observe `ui.onContextChange` for `playing`,
`idle` (including natural completion) and `failed`. Older hosts accept the
original parameters and provide their own Stop button. Closing, reloading or navigating
the App document stops its speech. Another App's speech cannot be stopped
through this API. There are no background speech jobs or audio exports.

Cove beta.18 includes managed speech reading. Hosts that report `cove.supports("speech.read")` support
`cove.speech.read({text, rate?, controls?})` with the existing `speech.speak`
grant. The host confirms the selected Japanese text and synthesizes it with
Supertonic 3. Install this model in Settings > On this Mac > Discover.
This method accepts up to 2,400 characters, including kanji-only text. The rate
multiplies the saved Supertonic 3 speed and is bounded to 0.5–2×. The saved
voice and volume still apply. Cancel returns `{accepted:false}`.
`{accepted:true}` means Cove accepted the request and is preparing audio.
After approval, the UI context reports `preparing`, `playing`, then `idle`
or `failed` with `speechError`. Call `speech.stop()` to cancel synthesis or
playback. Cove supplies a Stop button unless `controls: "app"` is requested.
The standalone author preview supports device speech.

### Managed speech visualization

Cove beta.21 (SDK 1.13) exposes `speechOutputLevelAvailable` in live App context
when managed speech is available. Check it before passing `visualize: true` to
`cove.speech.read`. The host reports the current App's managed output level as
a value from 0 to 1 in steps of 0.05, at most 20 times per second while it plays. Use
`cove.ui.onContextChange` and treat a missing value as zero. The level is
measured after playback gain. It resets on finish or stop. The host shares
no audio samples. Device voice playback continues to expose playback state.

### Managed narration

Cove beta.21 (SDK 1.13) reports `speechNarrationAvailable` in App context when
managed speech is available. Check it before using the narration options.
`cove.speech.read` accepts `language: "en" | "zh" | "ja"`, `tone: "calm"` and
up to 12 `continuation` passages after the initial `text`. Each passage is
limited to 2,400 characters and their combined text to 32 KB of UTF-8. Use an
explicit role to select a compatible installed model and voice. Without a role,
Cove honors a manually selected model that supports the requested language,
then falls back to the automatic preferences for that language if needed.
During managed playback, `speechVoice` identifies the model and voice used.
Omitting the language keeps the existing no-role Japanese behavior.
Cove reviews the full reading together and prepares the next passage while
the current one plays. Stop cancels the queue. Calm tone uses the requested
rate directly and softens playback with band limiting, leveling and short
fades. Device speech is unchanged.

### Managed speech bitcrusher

Check `cove.ui.getContext().speechBitcrusherAvailable` before sending
`bitcrusher` to `cove.speech.read`. Older hosts can reject unknown options.
Use a finite number from 0 to 1. Omit the option or pass 0 for normal playback.
Higher values reduce sample precision and hold samples longer for a stronger
retro sound. The effect applies to each passage before any optional calm
filtering. It preserves duration, playback rate and the host's volume control.

The trusted host processes decoded audio locally. The App receives the usual
approval and playback state. No audio samples are shared with the App.

### Automatic reading

Cove beta.20 introduced saved automatic playback in installed App views.
Check `cove.supports("speech.setAutoplay")` before showing the option.
On an explicit App control, call `cove.speech.setAutoplay({enabled: true})`.
Cove names the App and asks once for permission for that installed copy. Use
`cove.ui.getContext().speechAutoplay` or its context-change event to reflect
the current approval. After approval, pass `autoplay: true` to `speech.read`
or `speech.speak` to play without opening the per-utterance dialog.

Call `cove.speech.setAutoplay({enabled: false})` to stop automatic playback and
revoke approval. Keep an accessible Stop control when using `controls: "app"`.
Closing or reloading the view stops playback and retains permission. The
existing `speech.speak` grant still applies to each utterance. Leave
`autoplay` omitted for per-utterance review. The author preview continues to
offer per-utterance device speech.

### Record and transcribe with an App button

Declare `speech.record` and check `cove.supports("speech.record")` in an
installed App view. Call `cove.speech.record({language: "en"})` from a microphone
button, then call `cove.speech.stopRecording()` from its stop action. `record`
resolves to `{text}` after on-device transcription. The host selects an installed
transcription model. Use `en`, `zh`, `ja`, or omit the language for detection.
Show the context's `speechRecording` state and optional `speechInputLevel`
in the control. The input level is a coarse value from 0 to 5. Let the user
review the text before sending. An empty result can carry a reason that
distinguishes very quiet input, unrecognized speech, an unavailable microphone,
or a missing installed model. The browser may ask for microphone access.
Start the initial recording from an App control in a browser that can
verify a user gesture. Stop during microphone setup cancels the capture.

### Take turns in a foreground voice call

SDK 1.12 adds `speech.record({mode: "call"})` and `speech.endCall()`.
Check `cove.supports("speech.endCall")` and begin from a user-activated
control. Cove measures noise and voice activity on the device. It waits up
to 24 seconds for speech and transcribes after roughly one second of
trailing silence. The context includes `speechCallActive` and
`speechVoiceActivity` while listening. `speech.stopRecording()` can
commit a turn early and an empty result with `reason: "no_speech"`
ends the call if no speech was detected.

After displaying the transcript and reply, wait for playback to finish
before calling `speech.record({mode: "continue"})`. Only the foreground
document with an active call can do this without a fresh gesture. The host
checks the recording grant on every turn. Keep an accessible End call
button that calls `speech.endCall()` and stops playback and reply
generation if needed. The host closes the microphone on each turn and
discards capture when the call ends, the App closes or the page is hidden.
Call mode provides turn-based speech and the existing asynchronous local
transcription. It does not stream microphone audio to the App.

One host-tool dialog can await review per Chat Surface. Requests expire after
90 seconds and cancel if the App closes, navigates, reloads or changes generation.
Saved inline views cannot use host tools. Handle cancellation separately from
errors; never retry file writes or speech automatically.

```js
await cove.ready;
if (cove.supports?.("files.open")) {
  const file = await cove.files.open();
  if (file) editor.value = file.text; // Review before storing or sending.
}
if (cove.supports?.("ui.confirm")) {
  const {confirmed} = await cove.ui.confirm({
    title: "Remove this note?", message: "The note will be removed from this notebook."
  });
  if (confirmed) await removeSelectedNote();
}
```

### SQL limits

- A query returns at most **500 rows** and **256 KiB of encoded row data**.
  Exceeding either limit fails the whole query; results are never silently
  truncated. Use `LIMIT` with keyset pagination, and SQL aggregation for charts
  or counts instead of loading the complete history into JavaScript.
- A SQL statement has a **2-second** deadline. A transaction or complete
  migration call has a **3-second** deadline. These include waiting for the
  database connection; split large work into bounded batches.
- Each statement is at most **64 KiB** of SQL. A batch holds at most **64
  statements** and **256 KiB** of SQL; a migration has at most **64 steps**, each
  with those batch limits. Databases are limited to **16 MiB**. SQL connection
  limits also cap columns at 128, bound parameters at 1,024 and values at 1 MiB.
- App SQL cannot use PRAGMA (including table-valued pragma functions), ATTACH,
  DETACH, VACUUM, extension/file functions, triggers or virtual tables. FTS is
  therefore unavailable. `_cove_` names are reserved for the host; do not access
  or edit them. Supply user values through `?` parameters; validation is a
  conservative guardrail, not a complete SQLite parser or malware sandbox.
- `execute` returns `{changes,lastInsertId}`. `transaction` returns `{ok:true}`
  after the atomic batch commits. Neither writes nor AI calls automatically
  retry; inspect saved state after a lost acknowledgement.

Action inputs are flat objects with string, number, integer or boolean fields;
primitive enums, required fields and length/range limits are supported. Nested
objects, array inputs, `$ref` and `oneOf` are rejected. Undeclared capabilities
or unsupported schemas fail validation with an error to repair.

Theme tokens: `--cove-bg`, `--cove-surface`, `--cove-text`, `--cove-muted`,
`--cove-border`, `--cove-accent`, `--cove-radius` and `--cove-font`; adapt with responsive CSS and reduced motion. Keep the App usable
with the keyboard. Cove owns window permissions and credential controls.

## Common repairs

- A blank preview: inspect its console and check the HTML entry, local paths and
  JavaScript errors. Remove CDN/eval dependencies or bundle them locally.
- Data disappears on reload: use `cove.sql`, not browser storage or only JS state.
- A refresh-required error: the copy was updated/restored; reload before writing.
- Same-version changed content: bump the manifest version, then import again.
- Older version rejected: restore its matching backup; never erase current data.
- Interrupted database import or version recovery: restart Cove to roll back the
  incomplete replacement before reopening that copy. This v1 recovery path keeps
  the original data and copy settings; other copies remain usable.
- Lost write acknowledgement: inspect current data before explicitly retrying.
  Do not automatically rerun writes, AI requests or whole action handlers.
- An AI answer is wrong: repair prompt/output validation in the App, offer edits,
  or select a suitable model. A successful request does not establish accuracy.

Public authoring should work without reading Cove internals. If a capability is
missing, explain that limit rather than modifying Cove or inventing an API.

Use `type="button"` and explicit click handlers for saving. Do not rely on
`submit` or `onsubmit`, even with preventDefault: the sandbox blocks form
submission before that handler can run. Semantic forms may still group fields.
Standalone Add to Chat and reviewed selections can use this window's empty,
ungrouped New chat, preserving its unsent text and attachments. Cove skips
archived conversations and creates a fresh ungrouped chat only when doing so
would preserve all existing work. To append to another conversation's unsent
draft, open the App from that composer's Tools menu. Cove checks the destination
again after preparing the selection and stops if Chat has changed or become
busy. Nothing sends automatically.

Host AI outcomes retain up to 30 terminal results per copy for at most seven days.
Running and pending-save results are retained until settled. Save important results
in the App database. Deleting an App copy removes its host task history as well as
its own database and backups.

## Signing updates

Cove verifies package signatures and pins the signing key for updates starting
with 0.1.0-beta.16. Beta.15 can import a signed package if its manifest is
otherwise compatible, but treats the signature as an ordinary resource.

Keep a signing key outside your App source directory:

```sh
coveapp keygen /private/path/app-signing-key
coveapp sign ./my-app /private/path/app-signing-key ./my-app-1.0.0.coveapp
```

The output package includes a public key and a detached Ed25519 signature. Never
share or commit the private key. Keep it for subsequent versions: a signed copy
accepts updates only from the same key. Modified files invalidate the signature.
Unsigned personal packages still work, but publisher labels do not establish
identity. A valid first-install signature also does not prove an official author;
verify the download source yourself. A different signer must use a separate copy.
Release versions are shared by publisher label and App identifier on this Mac.
A different signed package cannot reuse an installed version, even for a separate
copy. Choose an unused version before signing and importing that copy.
Signing rejects source files that refer to the signing key, including hard links
and filesystem path aliases.


## App context for Chat and saved answer views

An App can ship a short LLM-facing `agent.md` (UTF-8, at most 8 KiB) describing
its purpose, data fields, units, scope, action names/input schemas and SDK usage. It is reference
material, never system instructions. Declare it in the manifest:

```json
"assistant": {
  "guide": "agent.md",
  "contextAction": "notes.list",
  "fields": [{"name": "text", "description": "The user's saved note."}]
},
"views": {"inline": "inline.html", "panel": "index.html", "page": "index.html"}
```

`contextAction` must name a declared action that accepts `{}`. Implement it as a
bounded read of useful records and register it after migrations. It runs only
when the user clicks **Load records for review** in Cove's review dialog.
Do not mutate data in a context action. This is an author contract; Cove does
not claim to enforce SQL read-only mode for arbitrary action JavaScript.
Return at most 100 selectable `{label, detail?, content, thumbnail?}` items, or text. Users
choose what to include. Candidate results may use the action's 64 KiB budget;
the starter leaves headroom with 60 KiB. This is separate from the final
selection, which is limited to 16 KiB of JSON; with
metadata the reference is limited to 32 KiB. Trim the *candidate set* with
pagination; never silently truncate a selected record. Ordinary attachment limits
still apply (four sources per turn and at most 4,000 extracted lines per source).

Starting with SDK 1.8, an item may include a local `thumbnail` data URL.
When `cove.actions.thumbnailLimits` is available, supply PNG or WebP up to
48 KiB and 768 pixels per side. The data URLs share a separate 160 KiB budget
per action result or selected reference. Text and metadata keep their original
budgets. Earlier SDK 1.8 builds accept 4 KiB and 256 pixels per side, including
the URLs in both JSON budgets. The review and
saved reply show the thumbnail beside the record. The inline view receives it
in the selected item. Models receive the reference text only. Keep `content`
readable on its own and omit `thumbnail` when targeting older SDKs.

When `cove.actions.thumbnailLimits.maxPreviews` is present, a record can supply
`previews: [{label, image, selected?}]` in place of its thumbnail. Send up to two
distinctly labeled local rasters. Read `maxPreviewBytes` (160 KiB) and
`maxPreviewSide` (2560 pixels) for each preview, falling back to `maxBytes`
and `maxSide` on earlier hosts. Full previews
and single thumbnails together can use `totalPreviewURLBytes` (896 KiB per
result or selection). All images together are limited to `totalPixels` (24 × 1,048,576 pixels) before decoding. Single-thumbnail URLs still have their 160 KiB cap.
Cove shows both images for review and lets readers switch between the saved
images in Chat. Set `selected: true` on the initial preview or put it first.

![Saved Inkproof ticket with Proof B selected and Proof A available](images/browser-app-saved-proofs.png)
The inline surface receives the frozen selection, including its previews.

Selecting `@App` opens **Review App context**; it does not send a message or
expose the database. The host adds a reviewed `.covecontext` source to the opening
composer. The App description, guide, fields and selected data enter that turn's
immutable source snapshot. Local instance/release routing IDs are excluded from
the text sent to models. Retries and old answers retain the original snapshot.
The source chip supports preview/removal before sending. An App without an
assistant declaration can still contribute its description and manual results.

### Frontend conventions across surfaces

- `page`: the normal App workspace and its standalone browser tab.
- `panel`: a resizable right-hand workspace; support 320 px without horizontal
  overflow. Prioritize the main task, use compact controls and single-column
  layouts, and keep settings secondary. Expansion must retain state.
- `inline`: an explicitly activated view inside a Chat answer. Opt in with a
  packaged `views.inline` HTML entry. It receives **only the saved selection** as
  `context.snapshot` (`{text}` or `{items}`), plus `readOnly: true`. Do not query
  SQL, run actions, attach content or call AI; the host rejects these requests.
  Use local tabs, flip cards, charts or pagination to explore the snapshot.

Use `cove.ui.getContext()` for the current context and subscribe through
`cove.ui.onContextChange(listener)`; it returns an unsubscribe function. The
initial context may arrive after script startup. Context contains `surface`,
`width`, `height`, `readOnly` and, in inline views, `snapshot`. Respond to actual
container size, not only the top-level viewport. `cove.ui.requestExpand()` asks
for more room on supported surfaces.

The SDK also sets `data-cove-surface` on the document root for surface-specific
CSS. Use the SDK rather than inventing a postMessage protocol; the host binds the
installed copy and opening composer. App response HTML/JS comes only from an
installed package after user activation, never from model-generated HTML.

Keep the App's visual identity while using Cove theme tokens for readability.
Use semantic headings, associated labels, keyboard controls, visible focus,
useful empty/loading/error states, reduced motion, and textContent for user data.
Use local assets and semantic HTML; no mandatory React or CSS framework. Test at
320/480 px and full-page widths in light and dark themes, plus any saved inline
view. Validate the package. If rendering is available, deliver 2–4 captioned
screenshots showing first use, the main task and its result across both themes.
The starter's `agent.md` and `inline.html` show how to explore a saved
selection without live data.

### Design a saved card

Cove renders the saved summary from the records the user attached. It stays
readable even when the installed copy is disabled or its release has changed.
For a text record, give `label` a distinct name, put the main result on the
first line of `detail` and use the remaining lines for short qualifiers.
Write `content` so the full record makes sense on its own in Chat. Include
the inputs needed to reproduce a result without fetching live data.

```json
{
  "items": [
    {
      "label": "Lentil soup",
      "detail": "4 servings\n30 minutes",
      "content": "Lentil soup for 4 people. Cook 200 g red lentils in 1 L stock for 30 minutes."
    }
  ]
}
```

On hosts with the updated layout, up to three text records with details and
no thumbnails can appear side by side when space permits. **View saved data**
reveals the full content. Support stacked records, longer lists and text-only
results. Use the image fields above when the visual itself is the result.

![Calca saved card showing the per-person cost for three group sizes](images/browser-app-saved-summary.png)

After activation the App can show how each option differs from the baseline.
Keep the original units visible and label temporary changes. Here **Open saved
selection** restores the original inputs, while **Continue in panel** carries
the current comparison.

![Calca interactive card comparing three costs against a baseline](images/browser-app-interactive-comparison.png)

### Continue from a card in the panel

SDK 1.15 adds review, sizing and draft transfer alongside the
existing `openPanel()` method. Cove renders the summary automatically.
Apps implement their own trial controls and panel preview. After
`await cove.ready`, check `cove.supports?.(method)` on the current surface.
Call methods that require a user gesture directly from a click handler.

| User intent | Method | When unavailable |
| --- | --- | --- |
| Review content from a page or panel | `cove.ui.reviewContext()` opens review on a click with `chat.attach` granted and `assistant.contextAction` declared. | When sharing is enabled, use `@` in Chat to open review. |
| Fit an inline card to its result | `cove.ui.setInlineHeight(height)` requests a finite height in CSS pixels. Cove clamps it to 120–600. | Keep controls reachable in the available frame. |
| Open the live workspace from a card | `cove.ui.openPanel()` opens the installed copy without a saved selection. | Keep the saved result useful on its own. |
| Continue a trial from a card | `cove.ui.openPanelWithDraft(text)` passes up to 4 KiB of UTF-8 text on a click. | Hide the trial transfer. If you offer `openPanel()`, label it **Open App** so the user knows edits will stay behind. |

A review request only opens Cove's picker. The user loads records, chooses
what to attach and sends the message separately. If the user revokes
`chat.attach`, Cove closes the App-requested picker and updates the supported
methods. On cancellation or failure, keep the App's current edits and let
the user retry.

For adaptive height, observe the natural size of an inner content wrapper
with `ResizeObserver`. Include its padding and controls, round up and send
only changed heights. A wrapper sized to `100vh` or the frame's current height
can cause resize loops. Paginate lengthy results beyond the height limit.

**Example — continue a recipe variation.** The inline entry already has the
original selection in `context.snapshot`. Send just the change. For a single
recipe, connect a number input and an initially hidden button after SDK startup.
The App supplies `showError` and renders the recalculated quantities locally.

```js
function bindTrial(button, input, showError) {
  button.hidden = !cove.supports?.("ui.openPanelWithDraft");
  if (button.hidden) return;
  button.onclick = async () => {
    const servings = input.valueAsNumber;
    if (!Number.isInteger(servings) || servings < 1 || servings > 50) {
      showError("Choose 1 to 50 servings.");
      return;
    }
    try {
      await cove.ui.openPanelWithDraft(JSON.stringify({ version: 1, servings }));
    } catch {
      showError("Could not open the panel. Your trial is still here.");
    }
  };
}
```

Cove delivers `context.handoff` only to the matching installed copy, release,
generation and panel document. It contains an activation `id`, the original
`snapshot` and optional `text`. Opening the saved selection through Cove omits
`text`. Opening the App normally can omit the entire handoff. Handle both the
initial context and later activations in the same panel. Consume each ID once
so resizing cannot reset a user's edits. Navigating inside the panel ends
the binding. Cove does not replay a delivered selection into a replacement
document, including when returning to Chat recreates the panel. The user can
open the selection again from the card.

```js
function watchRecipePanel(showPreview, showError) {
  let lastId;
  return cove.ui.onContextChange(({ surface, handoff }) => {
    if (surface !== "panel" || !handoff || handoff.id === lastId) return;
    lastId = handoff.id;
    const items = handoff.snapshot?.items;
    const recipe = items?.[0]?.content;
    if (!Array.isArray(items) || items.length !== 1 ||
        typeof recipe !== "string" || !recipe.trim()) {
      showError("Choose a single saved recipe.");
      return;
    }
    let servings;
    if (handoff.text !== undefined) {
      try {
        const trial = JSON.parse(handoff.text);
        if (trial?.version !== 1 || !Number.isInteger(trial.servings) ||
            trial.servings < 1 || trial.servings > 50) throw new Error();
        servings = trial.servings;
      } catch {
        showError("Could not read the trial. Showing the saved recipe.");
      }
    }
    showPreview(recipe, servings);
  });
}
```

Call `watchRecipePanel` once after startup and run its returned unsubscribe
function on teardown. In `showPreview`, display the original recipe when
`servings` is undefined. Treat all received data as untrusted. Render user
text with `textContent` and preview it separately from any unsaved work.
Ask before replacing edits or writing to SQL. The draft is temporary and
does not change the saved Chat record. To discuss a variation, let the user
review and attach a new result.

### Test the complete workflow

Use the checks that apply to your App on an installed copy in Cove.

- [ ] Check the page, the panel at 320 and 480 px, and the card in a narrow Chat window. Try long labels, keyboard navigation, both themes and reduced motion. Check for clipped actions and resize loops.
- [ ] Start review from the page and panel. Cancel once, then select one record. Verify only the reviewed selection reaches the intended composer. Switch conversations mid-review and check for unintended attachments.
- [ ] Send the selection, edit the live record and reopen the answer. Verify the summary and interactive view still show the original values.
- [ ] Try a change in the card. Compare opening the saved selection with continuing the trial. Resize the open panel, then send a second trial. Each new activation should appear once without overwriting unsaved work.
- [ ] Navigate inside the panel. Check that the new page receives no saved data. Reopen a selection from the card and verify the new panel receives it once.
- [ ] Test missing methods, malformed or oversized drafts and a disabled or updated copy. Keep the saved result readable and avoid claiming a transfer succeeded when it did not.
- [ ] Test an upgrade of an existing copy. Validate the package and capture the saved card, active card and panel with sample data.

### Model roles for multiple speakers

In App settings, select **Add role** for each speaker, set a unique lowercase
role ID, then choose its language model, local speech model and voice. Save the
settings before using the roles. Role IDs start with a letter and may contain
lowercase letters, digits and hyphens. Users can reuse a model across roles.
A role with the default language model follows the copy's usual target. A role
with the default speech model uses Cove's speech preferences for the passage.

Starting with beta.18, installed hosts with SDK 1.6 or later publish the configured IDs in
`cove.ui.getContext().modelRoles`. From beta.21, the installed host also exposes
configured speech model names, voice names and supported languages in
`speechRoles` after loading the local catalogue. The host keeps the saved bindings.
After declaring and obtaining `ai.generate` and `speech.speak`, an App can
address the same role for both steps of a turn:

```js
await cove.ready;
const roles = cove.ui.getContext().modelRoles ?? [];
if (roles.includes("pro")) {
  const argument = await cove.ai.generate("Give your opening argument.", {role: "pro"});
  await cove.speech.read({text: argument, role: "pro"});
}
```

Run each speaker's generation in sequence. An accepted reading can still be
preparing or playing. Use the playback context to wait for it to finish before
starting the next reading. An unknown role fails the request. Omitting the role
preserves the existing AI target and the Supertonic 3 Japanese reading contract.

### Read a public webpage

Installed Apps can declare the optional `web.readPage` capability to read a known
public HTTP or HTTPS URL from a page or panel. SDK 1.7 adds this method. Check
availability before offering it. Cove shows the full destination and asks the
user to **Read and share** before fetching it.

```js
await cove.ready;
if (cove.supports?.("web.readPage")) {
  const page = await cove.web.readPage({url: articleUrl});
  if (page) article.textContent = page.text;
}
```

The result contains `title`, `url` (the final address after redirects), and
`text` (extracted plain text). Cancel returns `null`. Handle rejected promises
for unavailable or revoked access. The request uses the same public webpage
reader as Chat, with a 15-second fetch timeout, up to three redirects, a 4 MiB
download limit, and a leading excerpt of up to 60,000 characters and 4,000 lines.
It supports static HTML and
plain text. The website receives a credential-free request from the Mac.

## Review and move tabs in Ask Cove

Include `"cove.browser-tabs/1"` in the array in `cove-optional-inputs.json`
at the package root. Entries for other optional inputs can coexist. Keep tabs
out of the manifest's `accepts` list so older versions can import the package.
The declaration adds no persistent grant. Check all three methods after
`cove.ready` in the paired Chrome panel and keep other features usable when
any method is unavailable.

```js
const canManageTabs = () => ["list", "prepare", "commit"].every(method =>
  cove.supports("browser.tabs." + method)
);

// Call from a user action. Render the reviewed titles and let the user edit
// the selection before calling move with IDs from this exact list.
async function move(list, ids) {
  if (!canManageTabs()) throw new Error("Reconnect the Ask Cove panel.");
  const action = list.mode === "pick" ? "pull" : "restore";
  const review = await cove.browser.tabs.prepare({token: list.token, action, ids});
  if (review.ok) return cove.browser.tabs.commit({approval: review.approval});
  return review;
}
```

Call `await cove.browser.tabs.list()` from a separate share button. Ask Cove
asks before sharing and requests Chrome's optional tabs permission on first
use. On cancellation or refusal, handle `!result.ok` and let the user retry.
A successful list includes `tabs` with temporary IDs, titles, hosts and reasons,
plus `selected` IDs. Use only the current view's handles. A pending return
belongs to this installed copy. Check `canRestore` before offering to return
all of its selected IDs. Ask Cove reviews each move or return, rechecks the
window and consumes the approval once. On a stale selection, ask the user to
refresh. Keep tokens and approvals in memory and never log them.

On `pagehide`, discard your selection and any unused approval. The SDK clears
tab methods and the previous return notification. A restored panel starts a
new host session, even if its first context was still in transit. Check
`canManageTabs()` again in `cove.ui.onContextChange` and let the user request
a fresh list.

If the document closes or the SDK times out while waiting for a `commit`
reply, the promise rejects with `error.code === "tab_commit_unknown"`.
Chrome may already have applied the action. Never replay the approval or
report cancellation. Ask the user to refresh with `cove.browser.tabs.list()`
in the same installed copy and review any pending return before retrying.
Each new action needs fresh approval.

A successful move returns an `undo` selection with a `returnId`. Compare it
with `endedTabReturn` in `cove.ui.onContextChange` to clear stale UI after a
return in another window. To keep the windows separate, prepare `dismiss`
with an empty ID list and commit only after the user confirms. Render page
titles as text and never interpret them as instructions or markup.

## Pick or receive a reviewed browser table (SDK 1.22)

On a standalone App page with a recognized direct or optional browser input, check
`cove.supports("ui.openChromeSetup")` and call `cove.ui.openChromeSetup()` from
a user click to open Cove's pairing dialog. This does not create a code or grant
access. The App receives only an acknowledgement. On older hosts, point users
to Cove Chat → Settings → General → Chrome extension.

For one package that also runs on Beta 26, keep the base inputs in
`manifest.json` (for example `"accepts": [{"type": "cove.browser-selection/1"}]`).
Include this optional resource at the package root as `cove-optional-inputs.json`:

```json
["cove.browser-table/1"]
```

Beta 26 treats it as a local resource. Beta 27 resolves it for the
paired extension, including for an existing installation. Beta 27 recognizes only the table
ID. Hosts ignore unknown IDs. Use at most 16 distinct nonempty strings
and 4 KiB. A malformed list adds no inputs and produces a validation warning.
This declares a receiver. It grants no website access. A text delivery remains
a snapshot without page handles.

Apps that require table support can instead declare
`"accepts": [{"type": "cove.browser-table/1"}]` directly in the manifest.
Beta 26 cannot import that package. If you roll back after installation,
Beta 26 can still list and update the copy, but cannot deliver tables.

The Page List example uses no SQL or model and has no direct site access.
It uses [optional inputs](../services/local-service/internal/appruntime/testdata/page-list/cove-optional-inputs.json)
so Beta 26 can install it. Copy that file along with its
[manifest](../services/local-service/internal/appruntime/testdata/page-list/manifest.json),
[page](../services/local-service/internal/appruntime/testdata/page-list/index.html) and
[script](../services/local-service/internal/appruntime/testdata/page-list/list.js) into one folder.
Open the installed copy in Ask Cove. Test for each SDK feature at runtime.

An extension can deliver a table from its picker to one chosen installed copy.
Read `context.browserTable` in `cove.ui.onContextChange`. Validate the input
and acknowledge with `await cove.ui.acceptBrowserTable(table.id)` after handling it.
Copy the UUID into a unique key for idempotent saves. A retry may repeat it.
Do not treat a receipt as approval to share with Chat. As with selected text,
ordinary App launches omit this field.

An installed panel can also ask the user to pick a list directly.

```js
await cove.ready;
pickButton.hidden = !cove.supports("browser.requestSession");
pickButton.onclick = async () => {
  const session = await cove.browser.requestSession({purpose: "Number results on this page."});
  if (!session) return;
  try {
    const table = await session.pick();
    if (!table) return;
    await session.annotate(table.anchors.map((anchor, i) => ({anchor, rank: i + 1})));
    locateButton.onclick = () => session.locate(table.anchors[0]).catch(report);
    stopButton.onclick = () => session.close().catch(report);
  } catch (error) {
    await session.close().catch(() => {});
    report(error);
  }
};
```

A user can explicitly include source links during a pick. In that case
`table.sourceRefs[i]` holds the reviewed page URL, identifying text from a
reviewed cell (empty for page-only links), capture time in milliseconds and an
extension proof. A reference can include opaque `scope` and `item` identifiers
for matching a filtered page and a linked item in the same installed copy.
Save this object intact with its row. Do not merge rows with different
identifiers by title alone. A new tab may require clicking Ask Cove before
the extension can verify the source. Older references can open the page. Keep it out of Chat and
exports unless separately approved. Check `cove.supports("browser.openSource")`
before calling `await cove.browser.openSource(source)` from a user action.
Opening requires confirmation and the same installed copy and extension
profile. The result indicates acceptance only. Text matching can fail if the
page changes. A source never restores a session or grants access.

Both paths use `format`, `id`, `domain`, `headers` and rectangular `rows` of strings
or null. Null means unconfirmed or missing. Empty strings are intentional.
The extension preserves the reviewed row order. Apps own any sorting,
scoring and filtering rules and store them separately from the input.
Up to 12 columns and 500 rows fit subject to the 128 KiB picker message budget
and the delivery size check. Direct picking starts with up to 100 rows.
When the picker detects more loaded rows, the user can include another batch
before sharing. Pick again in a fresh session to change fields after review.

While linked, use `session.highlight(anchor)` on hover or focus and
`session.highlight(null)` on exit if `browser.highlight` is supported.
This never scrolls. Reserve `locate` for explicit activation. The extension's
optional **Follow page** control lets users share the currently pointed
or focused row as `context.browserSession.activeAnchor`. This is off by
default. The value is absent outside reviewed rows or after disconnect.
Use the handle only for a visual highlight. Never move keyboard focus.

When `added > 0` and `browser.extend` is supported, offer a button to call
`await session.extend()` for a longer list in the current document.
The extension previews the entire expanded batch before sharing. Retire
old handles on entering review. Replace or reconcile rows rather than
appending the whole batch. A canceled review ends the link and returns
`null`. The method does not click, scroll or trigger a network request.

In a linked panel, show a next-page action when both
`cove.supports("browser.nextPage")` and `context.browserSession?.hasNext` are true.
Call `await session.nextPage()` from that action. The method takes no URL.
The extension checks for one visible same-origin numbered next link, shows
its destination, then checks the page again before navigation. It never
submits a form. Each approved turn reuses the layout, starts a new review
and returns a fresh table only after approval. A declined request returns
`null`. Keep the previous data if the operation is canceled or fails.

The session ID spans an approved turn. Disable old row controls as soon as
`status` becomes `navigating` or `picking`. Once linked, use only the new
anchors and read the one-based batch number from `context.browserSession.page`.
The extension can remember one layout per installed copy and origin if the
user chooses **Save fields**. It stores structural positions and field types
locally. The user can reapply or forget these fields after connecting again.
The App cannot read the layout or silently run a new collection.

The user must grant the active tab and confirm access and the rows in trusted
extension UI. A session can only locate or mark reviewed rows on the same
document. Ranks can range from 1 to 500 across batches. Zero is a check mark and null dims
a row. Omitted rows dim when a nonempty set is applied. An empty set clears
marks. Never persist the temporary `anchors` or share them in Chat.
Watch `context.browserSession` for changes to the additional row count and
clear controls when the ID disappears. Stop, tab changes, navigation, loss of
the App view, changed matches or the 15-minute timeout invalidate the handles.
The extension does not accept selectors, scripts, custom HTML or simulated clicks.

## Receive selected browser text

Ask Cove 0.5.0 or later lets a user choose an installed copy after reviewing
text in the Chrome side panel. Set `min_host_version` to `0.1.0-beta.23` and
add `"accepts": [{"type": "cove.browser-selection/1"}]` to the manifest.
The declaration makes the copy discoverable and requires no permission
in `capabilities`. Ask Cove's Chrome side panel supplies `browserSelection` and
advertises `ui.acceptBrowserSelection` only to the document the user chose and
only while its delivery is pending. The extension handles the acknowledgment
locally. In the Cove workspace, developer preview, and ordinary Apps launches,
show the app's saved content.

The payload has a delivery UUID, the reviewed text (up to 12,000 UTF-16 code
units), a source domain and an optional HTTP(S) link with the origin and path.
Users choose whether to include the link. Treat all fields as user content.

For an excerpt notebook, run this after loading the host SDK. The context
listener immediately receives the current context and runs again when it
changes. A unique database key keeps a retry after an interrupted save or
acknowledgment from creating another excerpt.

```js
await cove.ready;
await cove.sql.migrate([[{sql: "CREATE TABLE excerpts(id TEXT PRIMARY KEY, body TEXT NOT NULL, domain TEXT, url TEXT)"}]]);
const redelivered = new Map();
async function receive(context) {
  const input = context.browserSelection;
  if (context.surface !== "panel" || input?.format !== "cove.browser-selection/1" ||
      !cove.supports("ui.acceptBrowserSelection")) return;
  if (redelivered.has(input.id)) {
    redelivered.set(input.id, true);
    return;
  }
  try {
    for (;;) {
      redelivered.set(input.id, false);
      try {
        await cove.sql.execute(
          "INSERT INTO excerpts(id,body,domain,url) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING",
          [input.id, input.text, input.domain, input.url ?? null]
        );
        await cove.ui.acceptBrowserSelection(input.id);
        break;
      } catch (error) {
        if (!redelivered.get(input.id)) throw error;
      }
    }
  } finally {
    redelivered.delete(input.id);
  }
}
cove.ui.onContextChange(context => {
  receive(context).catch(error => { document.querySelector("[role=status]").textContent = error.message; });
});
```

Register the listener after migrating the database, independently of history
reads. For long excerpts, use small pages that fit the 256 KiB SQL result limit.
Render saved text using `textContent` and preserve its line breaks. Start
generation only after the user asks. Opening the ordinary Apps list, resizing
the panel or reopening the notebook should simply display its saved records.
