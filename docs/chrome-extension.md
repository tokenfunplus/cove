# Ask Cove for Chrome

Ask Cove sends selected text and an optional question to an installed on-device chat model chosen in the Chrome side panel. Chrome 123 or later and Cove 0.1.0-beta.22 or later for Apple Silicon are required.

The browser client source and its packaging instructions are in the
[cove-extension repository](https://github.com/tokenfunplus/cove-extension).

## Try it locally

1. Open Cove and install a chat model under **Settings → On this Mac**.
2. Extract `Ask-Cove-Chrome.zip`. Open `chrome://extensions`, turn on **Developer mode**, and choose **Load unpacked**. Select the directory containing `manifest.json`.
3. Open **Settings → General → Chrome extension** in Cove, choose **Create pairing code**, and copy the code. Open **Ask Cove** from the Chrome toolbar, paste the code, and choose **Connect to Cove**.
4. On an HTTP or HTTPS page, select text and choose **Ask Cove** in the right-click menu. Review the editable selection and question, choose an installed model, and choose **Send**. **Stop** cancels the active turn. Reopening the side panel in the same Chrome session restores the latest turn.

The extension remembers the model choice in Chrome. The choice applies to
extension chat turns. See [ADR 0086](adr/0086-select-the-chrome-chat-model-independently.md).

The code includes the actual port chosen by Cove and expires after five minutes or one use. A new pairing replaces the previous one and creates a fresh **Ask Cove in Chrome** conversation. The connection expires after 12 hours and can be revoked from Cove Settings. By default a restart requires a new pairing. Ask Cove 0.4.0 offers **Remember on this Mac** with Cove 0.1.0-beta.24 or later. This option lets Chrome reconnect on the same port until the original 12-hour deadline or revocation. Chrome keeps the grant in extension-only local storage for this option. Cove stores the verifier, scope, original expiry and bound port. If the port changes or the saved connection predates port binding, pair again. If disconnect reports a cleanup error, retry Disconnect or revoke from Cove Settings. Prior turns remain in Cove history. Questions in one pairing share that conversation and its context.

## Build and verify

Run `make package` in cove-extension to build `dist/Ask-Cove-Chrome.zip`. Run
`make package-macos` in Cove to build the companion Mac app and DMG. Set
`COVE_PACKAGE_DIR` to select a different output directory for the Mac package.

The unpacked manifest carries a public key to keep the development extension ID stable. Chrome Web Store builds omit that key. Cove accepts the unpacked extension and the Chrome Web Store listing (`fgillimafbdjcfoaickncnjoiiffgpob`). Chrome reads the selection through its context menu. The extension has loopback host permission and keeps the pairing credential and drafts in Chrome session storage. The side panel calls the service only after pairing and submits selected text only on an explicit Send.

Cove exposes a versioned extension API for pairing, model status, scoped turns, SSE and cancellation. The Chat Surface creates codes and revokes access with its existing Browser Session and CSRF checks. The extension gets its own credential and can access only extension turns in conversations created by that grant. Chat handles generation, idempotency, cancellation and persistence using its existing on-device-only policy. Cove's single active work slot applies across desktop and Chrome.

## Open Mini Apps

Pair Ask Cove, then choose **Apps** in the side panel. The list shows enabled
Mini Apps already installed in Cove. Choose a copy to open it in the side panel
and **Back** to return to the list. **Open in Cove** opens the same installed
copy in its full workspace. Install and manage copies from Cove's app library.
The list and workspace show the icon packaged by each App. Apps without an icon
use an initial.

The side panel uses the copy's existing local App database. Its available App
tools include confirmation, notices, and text generation with a permitted
managed model. Use the full Cove workspace for file, speech, image, or
chat-handoff workflows. Closing the side panel or leaving **Apps** closes the
view. Reopen the view after a package or permissions change in Cove.

## Save and revisit Highlights

Use Cove 0.1.0-beta.23 or later, Ask Cove 0.3.3 or later, and an enabled Reading
Inbox copy that declares `inbox.browserClippings`.
Reading Inbox 3.2.2 paginates the shelf within the encoded response limit.
Cove 0.1.0-beta.22 supports opening Mini Apps and predates Highlights.
If Highlights asks you to update Cove, install the newer Mac build and pair
again. If it asks for Reading Inbox, install, update, or enable a copy in Cove
and reopen **Highlights**.

The paired Apps response includes `supportsBrowserClippings` for the Local
Service and `browserClippings` for each eligible copy. The extension can
distinguish a host update from a missing or disabled copy even with an empty
Apps list.

In Chrome, select up to 2,400
characters and choose **Save to Reading Inbox**. Choose a copy in **Highlights**
the first time. A pending selection can be saved after pairing. Saved entries are
available in that copy's desktop shelf, and the side panel can search them, add a
note, change color, or undo a new save. Highlighting works without a chat model.

Choose **This page** to restore highlights in a tab that has granted access.
**Locate** finds a saved excerpt in its original page. For an ambiguous or
changed passage, the saved excerpt remains readable. Select the matching text
again and choose **Relocate** to refresh its location. **Auto-restore on this
site** requests optional host access for the site and restores highlights on
navigation while Highlights is open and paired.

Choose multiple highlights and **Ask Cove** to review them in a
Chat draft. **Send** starts the on-device turn. The answer panel links the
numbered references back to the selected clippings. **Add to Project** copies the
selected highlights into one Markdown Project Source. The existing Project
limits apply, including at most three fixed sources and 60,000 extracted
characters across them.

**Open PDF** opens text from a selected local PDF using Cove's existing PDF
parser. Select text in the extracted page to save a clipping linked to its page
number and document fingerprint. Reopen the same PDF to locate it. On a YouTube
watch page, use **Save YouTube time to Reading Inbox** to store the current
timestamp. Markdown exports the selected highlights. JSON backs up browser
highlights, including their locations, and imports merge by highlight ID.

## Reading and voice tools

Use Cove 0.1.0-beta.24 or later with Ask Cove 0.4.0 or later. Install Reading
Inbox 3.3.0 or later for full article saves. Update your existing copy to
preserve its shelf. The public Beta 23 DMG lacks the reader and voice routes.

* Click Cove on a webpage and open **Chat → Page**. Enable the optional site
  toolbar to annotate selections, translate, ask, edit saved marks and review
  writing suggestions. Alt-only mode suppresses ordinary text selection
  prompts. Use the same control to disable the toolbar. The page receives
  replacement text only when you choose **Replace selection**.
* **Reader** offers paragraph translation, theme, spacing, font and progress.
  **Save article** stores up to 120,000 UTF-16 units of extracted text plus
  tags, author and a cover link if provided. It does not archive page assets.
  **Ask page** previews up to 10,500 characters. **Summarize page** sends
  page text to the local model and uses intermediate summaries for long pages.
  Page text and untrusted answer content cannot initiate App actions.
* Unsent explicit saves persist on the browser profile until the chosen copy
  acknowledges them in Highlights. Open the panel to sync. When disconnected
  the open panel retries temporary outages. A changed port needs new pairing.
* **Chats** lists up to 24 recent turns in this browser session. Selecting an
  earlier turn displays it and continues in its original conversation. A new
  chat starts independent context. Templates are local browser preferences.
* **Capture** accepts an image, a visible tab or a window chosen in Chrome.
  Review or crop before sending to SmolVLM or InternVL. **Extract text** uses
  Apple Vision and removes the attachment. The service accepts PNG up to 4 MiB.
* Install a speech model in Cove for **Read** and **Listen**. Install a local
  transcription model for **Dictate** or **Transcribe audio**. A recording
  stops at two minutes. Review the transcript before sending. Chrome handles
  capture and microphone permission. No remote speech service is used.
* The PDF original view uses PDFKit and a selectable text layer. Highlights
  are stored separately. Reopen the same text PDF to restore them. A PDF is
  limited to 4 MiB and 50 pages. Scans without a text layer are unsupported.

Quick text tools require the matching reader build. Each translation, rewrite,
tag suggestion or intermediate summary runs locally without creating a chat.
Only the final page summary enters history, without any pending screenshot.
Backup format 2 includes article text. Restore it with a snapshot-capable
Reading Inbox copy. Format 1 highlights remain importable.
