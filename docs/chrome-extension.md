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

The code includes the actual port chosen by Cove and expires after five minutes or one use. A new pairing replaces the previous one and creates a fresh **Ask Cove in Chrome** conversation. The connection expires after 12 hours and can be revoked from Cove Settings. Restarting Chrome or Cove requires a fresh pairing. Prior turns remain in Cove history. Questions in one pairing share that conversation and its context.

## Build and verify

Run `make package` in cove-extension to build `dist/Ask-Cove-Chrome.zip`. Run
`make package-macos` in Cove to build the companion Mac app and DMG. Set
`COVE_PACKAGE_DIR` to select a different output directory for the Mac package.

The unpacked manifest carries a public key to keep the development extension ID stable. Chrome Web Store builds omit that key. Cove accepts the unpacked extension and the Chrome Web Store listing (`fgillimafbdjcfoaickncnjoiiffgpob`). Chrome reads the selection through its context menu. The extension has loopback host permission and keeps the pairing credential and drafts in Chrome session storage. The side panel calls the service only after pairing and submits selected text only on an explicit Send.

Cove exposes a versioned extension API for pairing, model status, scoped turns, SSE and cancellation. The Chat Surface creates codes and revokes access with its existing Browser Session and CSRF checks. The extension gets its own credential and can access only extension turns in its paired conversation. Chat handles generation, idempotency, cancellation and persistence using its existing on-device-only policy. Cove's single active work slot applies across desktop and Chrome.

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

## Map a selected passage in Cove

Pair the updated Ask Cove extension with a Local Service that supports browser
captures. On an HTTP or HTTPS page, highlight a passage and choose **Map in
Cove**. The extension keeps the selected words and source domain available for
review. **Include page link** is optional and shows the exact address after
removing credentials, the query and the fragment. Keep a continuous excerpt of
up to 12,000 UTF-16 code units.

**Continue in Cove** opens a trusted local Chat Surface to choose a conversation
and review the draft. Select **Send** there to submit it to that conversation's
selected model. The capture endpoint does not start a Generation. An unsuccessful
handoff can be retried with the same selection ID. **Copy selected text** also
works while Cove is unavailable. The explicit menu action can read the selected
words once from the clicked frame to preserve paragraph breaks. If the frame
is inaccessible or the words changed, the side panel shows Chrome's original
menu selection.

The Local Service keeps pending content in memory for 15 minutes. Accepting or
dismissing the selection releases its text. A receipt remains for 30 minutes
to deduplicate retries. Restarting the service clears both and invalidates the
pairing. Select an idea in the resulting map to read its original passage.
See [reviewed selections and answer maps](adr/0087-map-reviewed-passages-in-chat.md).
