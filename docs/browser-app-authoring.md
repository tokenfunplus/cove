# Build a personal Cove App

An App is a folder containing `manifest.json`, an HTML entry and local assets.
Cove installs that folder or a ZIP-based `.coveapp`, runs your UI in a sandbox,
and keeps one SQLite database per copy. The App owns its layout, interaction and
business rules. No Cove source changes or application server are needed.

This contract requires a Cove build supporting `cove.browser-app/1`. Older
JSON/declarative Mini App installers do not support it. The current development
build supplies this runtime; do not assume an older public Mac release does.

## Build and deliver

1. Ask for the user's idea and only the essential missing details. Propose a
   small useful first version, then build it using ordinary HTML/CSS/JavaScript.
2. Start with the complete example below. Choose your own publisher/app IDs and
   design a screen appropriate to the idea, including empty, loading and error
   states. Give important controls clear labels and support narrow screens.
3. With terminal tools, run `coveapp validate APP_FOLDER`, then
   `coveapp dev APP_FOLDER` to inspect and repair the actual UI. `--simulate`
   explicitly enables simulated AI; `--model-endpoint LOOPBACK_URL` enables a
   real local compatible model with review. Simulation is not real-model proof.
4. Deliver the folder, or run `coveapp pack APP_FOLDER OUTPUT.coveapp`. A user of
   a browser AI can save the generated files into a folder and select that folder
   in Cove. They do not need Node, a build tool, ZIP renaming or a terminal.
5. In Cove, open Mini Apps, choose Import app/folder, review access and Install.
   Open the installed copy, exercise the primary workflow and reload it. Test
   persists data; a screenshot or successful validation alone is insufficient.
6. For a change, preserve publisher/app IDs and earlier migration steps, append
   needed migrations, and increase `version`. Import the new package and choose
   Update for the existing copy. Test that its previous data remains available.

## Minimal example

Create these two files at the root of a new folder. The example is a starting
point, not the required appearance for every App.

`manifest.json`:

```json
{
  "format": "cove.browser-app/1",
  "publisher": "my-tools",
  "app": "tiny-notes",
  "name": "Tiny Notes",
  "description": "A quiet place for short notes.",
  "version": "1.0.0",
  "entry": "index.html",
  "capabilities": ["chat.attach"],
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
    body { margin: 0; padding: 24px; font: 15px system-ui;
      background: var(--cove-bg, #faf9f5); color: var(--cove-text, #252820); }
    main { max-width: 640px; margin: auto; }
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
  <p id="status" role="status">Opening your notes…</p><ul id="notes"></ul>
</main><script>
  const input = document.getElementById('text');
  const status = document.getElementById('status');
  async function listNotes() {
    return cove.sql.query('SELECT id,text FROM notes ORDER BY id DESC LIMIT 50');
  }
  async function render() {
    const list = document.getElementById('notes'); list.replaceChildren();
    for (const note of await listNotes()) {
      const item = document.createElement('li');
      const text = document.createElement('span'); text.textContent = note.text;
      const attach = document.createElement('button'); attach.textContent = 'Add to Chat';
      attach.onclick = () => cove.chat.addToDraft(note.text).catch(showError);
      item.append(text, document.createElement('br'), attach); list.append(item);
    }
  }
  function showError(error) { status.textContent = error.message; }
  async function addNote({text}) {
    await cove.sql.execute('INSERT INTO notes(text) VALUES (?)', [text.trim()]);
    await render(); return {text: 'Note saved.'};
  }
  (async () => {
    await cove.sql.migrate([[{sql:'CREATE TABLE notes(id INTEGER PRIMARY KEY,text TEXT NOT NULL)'}]]);
    cove.actions.register('notes.list', async () => ({items:(await listNotes()).map(note => ({label:note.text.slice(0,70),content:note.text}))}));
    cove.actions.register('notes.add', addNote);
    await render(); document.getElementById('save').disabled = false;
    status.textContent = 'Ready.';
  })().catch(showError);
  document.getElementById('save').onclick = async () => {
    if (!input.value.trim()) return;
    try { await addNote({text:input.value}); input.value=''; status.textContent='Saved.'; }
    catch(error) { showError(error); }
  };
</script></body></html>
```

## SDK essentials

Cove supplies `/cove-sdk.js`. Never copy session credentials or Provider Keys
into an App. Use local files instead of CDN scripts, fonts, styles or remote
images. Inline code/styles and local modules are supported; evaluation from
strings and direct network calls are blocked. `localStorage` and IndexedDB are
not the App's persistence contract in this opaque-origin sandbox.

- `await cove.sql.query(sql, params)` returns an array of row objects. Use unique
  column aliases in joins. Parameter values are strings, numbers, booleans/null.
- `await cove.sql.execute(sql, params)` returns `{changes,lastInsertId}`.
- `await cove.sql.transaction([{sql,params}, ...])` executes a bounded atomic
  batch. Never send BEGIN/COMMIT, PRAGMA, ATTACH or VACUUM yourself.
- `await cove.sql.migrate([step1, step2, ...])` runs missing steps atomically.
  Each step is an array of `{sql,params}`. Steps are immutable and append-only.
  Call it before rendering editable UI or registering actions. No JavaScript
  callbacks or async work run inside a SQL transaction.
- `await cove.ai.generate(prompt)` returns final text; requires `ai.generate`.
  The user selects the model in Cove. Calls may require trusted review. Trigger
  AI from an explicit user control, show progress/errors, allow cancel through
  `cove.ai.cancel()`, and let users review/edit output before saving. Do not ask
  for a Key, contact a Provider directly, or silently replace the selected model.
- `await cove.chat.addToDraft(text)` requires `chat.attach`. It appends reference
  text, never sends it. From Chat, the target is the opening composer; standalone
  Apps use global New chat. Limit each addition to 16 KiB of UTF-8 text.
- `cove.actions.register(name, handler)` exposes a declared handler to the manual
  Chat picker. Reuse the handler from App buttons. Return `{text:"..."}` or
  `{items:[{label:"...",detail:"optional",content:"selected reference text"}]}`.
  Results have at most 100 items and 64 KiB total UTF-8 JSON. Cove renders plain
  text/checkboxes, not arbitrary JSON or your App UI. No action chains or model
  tool calling in this version.

Action inputs are flat objects with string, number, integer or boolean fields;
primitive enums, required fields and length/range limits are supported. Nested
objects, array inputs, `$ref` and `oneOf` are rejected. Undeclared capabilities
or unsupported schemas fail validation with an error to repair.

Theme tokens: `--cove-bg`, `--cove-text`, `--cove-muted`, `--cove-border` and
`--cove-accent`; adapt with responsive CSS and reduced motion. Keep the App usable
with the keyboard. Cove owns window permissions and credential controls.

## Common repairs

- A blank preview: inspect its console and check the HTML entry, local paths and
  JavaScript errors. Remove CDN/eval dependencies or bundle them locally.
- Data disappears on reload: use `cove.sql`, not browser storage or only JS state.
- A refresh-required error: the copy was updated/restored; reload before writing.
- Same-version changed content: bump the manifest version, then import again.
- Older version rejected: restore its matching backup; never erase current data.
- Lost write acknowledgement: inspect current data before explicitly retrying.
  Do not automatically rerun writes, AI requests or whole action handlers.
- An AI answer is wrong: repair prompt/output validation in the App, offer edits,
  or select a suitable model. A successful request does not establish accuracy.

Public authoring should work without reading Cove internals. If a capability is
missing, explain that limit rather than modifying Cove or inventing an API.

Use explicit button handlers or prevent the default form submission. The sandbox disables native form navigation.
Standalone Add to Chat appends to this window's existing empty, ungrouped New chat,
including its unsent text and attachments. If another conversation has an unsent
draft, the handoff is rejected; open the App from that composer's Tools menu to
append there. A new ungrouped chat is created only when doing so would discard
nothing. A changed or busy destination rejects the handoff. Nothing sends automatically.

Host AI outcomes retain up to 30 terminal results per copy for at most seven days.
Running and pending-save results are retained until settled. Save important results
in the App database. Deleting an App copy removes its host task history as well as
its own database and backups.
