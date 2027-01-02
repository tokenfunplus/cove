# Using Cove

For continuous multi-model discussions, see [Debate mode](debate.md).

Cove is a local-first AI chat application for Apple Silicon Macs running macOS 13 or later. Its menu-bar Launcher starts a Local Service and opens the Chat Surface in your browser or the Quick Panel. Messages, titles, and prompts support Unicode content.

This guide covers [Beta 32](releases/0.1.0-beta.32.md). For Beta 31, see the [previous guide](https://github.com/tokenfunplus/cove/blob/v0.1.0-beta.31/docs/user-guide.md).

## New in Beta 32

- Open **Search** in the sidebar to find chats, saved answers, memories, canvases and saved transcripts in English, Chinese and Japanese. Preview a result or jump to the matching passage.
- Search documents and Project materials by meaning or combine keywords with semantic ranking. Optional approximate search can speed up larger indexes, but it can miss matches.
- Install Mili TTS in **Discover** to read Chinese and English text aloud locally.
- Choose the chat interface language and optionally enable model predictions for follow-up questions.
- Pair a trusted native app in **Settings → General → Desktop apps** to use local text generation while Cove is running. Revoke access from the same screen.

## Install and upgrade

**Source builds** upgrade to [schema 42](adr/0139-share-immutable-context-prefixes.md). Back up each data directory before running a source build. To return to Beta 32 or earlier, restore a compatible pre-upgrade backup.

**Back up every data directory before opening Beta 32.** Beta 32 upgrades the database from schema 38 to 41. Beta 31 and earlier cannot open the upgraded database. To go back, restore a compatible backup.

1. Quit Cove. Quitting the Mac app leaves separately started services running. Run `make stop-local` in **every checkout** where you used `make start-local`. Each checkout stops only its own service. Stop any manually launched services too.
2. Confirm in Activity Monitor that all relevant `cove-local-service` processes have exited before copying or restoring data. If a stop fails, wait for exit and retry before proceeding.
3. Copy the entire Mac app data folder (by default `~/Library/Application Support/cove/`) and each distinct folder used with `COVE_DATA_DIR` or `--data-dir`. Keep the backups separate and note each original path.

To return to an older release, repeat steps 1 and 2. Move each upgraded folder aside to preserve newer conversations and settings. Restore the matching pre-upgrade backup to each original path before starting the older version.

For a published build, download the disk image from [Cove releases](https://github.com/tokenfunplus/cove/releases), open the DMG and drag Cove to Applications. A checksum file accompanies the download. Check the release page for Apple signing and notarization status.

Existing Cove history and settings remain in the local data directory. Provider Keys remain in macOS Keychain. Under Check for Updates, Check Stable Releases follows the stable channel; Check Beta Releases explicitly checks for newer betas, release candidates, or final versions. Builds before beta.4 can download beta updates from GitHub Releases.

The Launcher menu offers Open Quick Panel, Open Chat, New Chat, and Settings. When setup is needed, choose **Set Up Local Models…** or **Set Up Provider**. The status line shows active model work and download progress. Launcher Settings contains Launch at Login and the optional Quick Panel shortcut. macOS may require approval for a login item. Login launches stay in the menu bar without opening the browser. Manual launches and reopening Cove open Chat. If the Local Service fails, choose Retry and Open Chat.

If you see [**Reopen Cove to continue**](images/chat-session-expired.png), copy any unsaved work before closing the tab. Click the Cove icon in the Mac menu bar and choose **Open Chat**. The new tab starts a fresh session.

Troubleshooting contains Restart Local Service, Open Data Folder, and Copy Diagnostics. The diagnostic summary excludes credentials, launch URLs, errors, and conversations. Check for Updates groups stable and explicit beta checks. After a newer release is found, the menu displays Update Available and keeps its download link available after dismissing the alert. About Cove contains the installed version/build and a Release Notes link for that exact version, including beta releases. Help & Feedback opens the user guide or issue tracker without submitting a report.

## Start your first chat

On a new workspace, choose how to run your model.

- **On this Mac** shows the download size and model limitations. Choose a model, install it, then choose **Use in this chat** when it is ready. Installation alone leaves your selection unchanged. Local inference needs the bundled runtime.
- **Cloud provider** opens the chosen preset. Enter your key, test the connection, choose an initial model and save.
- **Local server** offers Ollama and LM Studio. Start the server and load a model first, then test and save the connection. A loopback server is managed separately from Cove's offline models.

If the connection is saved but the model selection fails, choose **Retry model selection**. Your saved connection and key remain in place.

After setup, type in the empty chat or choose **Summarize a document**, **Polish my writing**, or **Compare answers**. The document shortcut opens the file picker even in Focus mode. On narrow screens, open **Tools** for **Read webpage** and **Review context**. The three-dot menu in the header contains **New debate** and **Answer tools**. In Focus, **Tools** also contains **Attach files**. Review the draft before you send it. Suggestions disappear when you start typing or add an attachment.

If you see **Waiting to save on this Mac**, leave Cove open while it retries the save. Check that the Mac has free disk space. Cove will not send your prompt again. The affected chat must finish saving before you can delete it or clear history. If the database and the recovery file are both unwritable, quitting can lose the unsaved answer.

## Switch workspace views

Choose **Chat**, **Workbench**, or **Debate** at the top of the workspace. On narrow screens the buttons sit below the conversation title. Exit Focus mode to see them again.

![Chat with the three workspace views above a sample reading club invitation](images/workspace-chat.png)

**Chat** returns to the conversation. **Workbench** reopens your working draft. **Debate** returns to the last debate you visited in this window if it is still in the conversation list. Otherwise it opens [debate setup](debate.md).

## Use a Mini App

Choose **Mini Apps…** in the Launcher. Open **Import app**, then choose a ZIP-based `.coveapp` file or an app folder with a `manifest.json` and an HTML entry. Use an app from an author you trust. Review its requested access, name your copy and choose **Install app**. Each copy has a separate database on this Mac. New optional permissions start off. During installation or update, **Allow all** checks all requested permissions, including external AI if offered. Clear any you do not need or click the checked box again to clear all. Text generation follows the first active Chat model unless you choose an override in App settings. Cove shows each external prompt for approval.

You can also drop one `.coveapp` file onto **My apps** to open the same review.
Click a card to open it. Use the window icon to open a separate Mac window or the speech bubble to use the app in Chat.
Press `/` to search by name, description, group or publisher. Use the arrow keys to focus an app and press Enter to open it. Press Esc in the search field to clear the query.

![My apps showing a pinned app, filters and layout controls](images/my-apps-library.png)

Choose **Grid view** to browse descriptions or **List view** to fit more apps on screen.
Choose **All apps**, **Pinned**, **Recent** or a group in the sidebar. In narrow windows, select a group from **Groups** above the results.
The counts follow your search. Pin an app from its card or the **•••** menu.
Open its **•••** menu to rename, manage, open in a new tab or move the app
to a group. Drag cards or choose **Earlier** or **Later** to reorder them.
**Recent** always follows opening time. To return to pins first, then recent apps, open **Manage groups** with the pencil beside **Groups** and choose **Reset app order**. The layout, groups, ordering and pins are
saved in this browser profile.

**Updates** checks public release metadata from hicove.io when you open a
nonempty library and hourly while it stays open. Your app list stays on this
Mac. You can turn automatic checks off or choose **Check now**. When several updates are available, search by app name or publisher. Expand an entry to review the
version, feature and permission changes, then open the catalog to download
the package. Check the source before importing.

Cards show active windows, background tasks and requests awaiting approval.
Return to the requesting window to approve a prompt. Select **Waiting to save**
to retry saving a result. **••• → Storage and backups** shows the database,
backups and current package size. You can back up the database, export the
app, restore a matching database or recover a previous version when available.
Restoring a database clears optional permissions.

When an app is open, its toolbar has **My apps**, **Use in Chat**, **Open in Mac window** and **App settings**. Open **More app options** (•••) to see the version, open the app in another tab, or import another app.

In browser Chat, type `@` and choose an installed copy to open it beside your conversation. In **Review App context**, you can attach the App guide or choose **Load records for review** if the App offers it. Select the records you want, attach them to the draft and click **Send** when ready. To run a manual action, open **App actions** in the panel. You can also open the App in its own tab.

A compatible installed Mini App can ask to take up to four photos on your Mac. Review the recipient, timer and photo count. **Start** takes the sequence and sends all the original stills to that copy automatically. If offered, **Adjust first** opens a preview and shares your chosen portrait levels when you start. The App receives the real background even if the preview replaces it. **Cancel** or switch windows to discard the whole sequence before delivery. Spoken cues need a separate speech grant.

To update, import the newer package, select the existing copy and choose **Back up & update**. Reopening the same package keeps the existing permissions. To change them, use **App settings**. If the installed copy is signed, its update must use the same signing key. The app's settings let you export its package and database, restore a matching database backup or recover the previous version with its data. Deleting a copy removes its local database and backups.

To try a working example, import the Tiny Notes starter folder from `/Applications/Cove.app/Contents/Resources/mini-apps/examples/starter`. See the [browser App author guide](browser-app-authoring.md) to build your own.

### Use local images in a Mini App

In **Settings → On this Mac → Discover**, install a model for image recognition
or image generation. Open a Mini App that declares the corresponding permission
and enable it in the App's settings. An App can also open the filtered Discover
view when it has no ready model.

The bundled example is in `/Applications/Cove.app/Contents/Resources/mini-apps/examples/local-images`. Import that folder to try both operations.

For recognition, choose a PNG (up to 4 MiB) in Cove, click **Recognize PNG**,
then review and **Share answer**. Only that answer goes to the App. For generation,
review the description, choose the local model and click **Generate preview**.
Select **Use this image** to return the PNG. **Cancel** discards the request.

## Connect a phone

Choose **Pair a Phone…** on the Mac. Select **Standard** to pair through the Cove website or **Local HTTPS** to pair offline using the certificate shown on your Mac. Choose **Show QR Code**, scan with your phone camera and compare the six digits. Choose a local chat model or **Off**. Check individual Mini Apps for read access to their own records and photos. Select **Add photos and edit records** to allow changes and reveal **Delete records**. **Allow All** checks every listed copy and every available permission, including deletion. It leaves the Chat model unchanged. Review the permissions before choosing **Allow Once**. Both modes need direct Wi-Fi connectivity. See [phone setup and certificate instructions](phone-access.md).

Check **Phone camera** for a compatible Mini App to [review and share one photo or a burst of three](phone-access.md#photos-audio-and-shortcut-transfers) on your phone. Saving photos on your Mac requires **Add photos and edit records**. Export photos before deleting an installed copy. Mini App database backups exclude the photo files.

## Use the Quick Panel

Choose **Open Quick Panel** from the Cove menu bar. To open it from any app, enable **Launcher Settings > Quick Panel Shortcut: ⌃⌥C**, then press **Control-Option-C**. When Cove is ready, the panel opens with the composer focused so you can type immediately.

Type a question, paste text, or drop a supported file into the panel. Send your message and read the answer there. Use **Pin Quick Panel** to keep it above normal windows while you work. Press **Escape** or the shortcut again while the panel has focus to hide it. Hiding the panel keeps your unsent text and attachments in memory for the next time you open it. [Supported files and limits](#ask-about-files).

With text in the panel, choose **Explain**, **Polish**, or **Translate** to add an editable instruction. Translate asks for English. Choose another action to replace the instruction, or click the same action again to remove it. Attached files offer shortcuts such as **Find key facts** or **Describe image**. These shortcuts prepare requests for the selected model. For local text recognition, open **Tools** and choose the OCR tool under **Process files on this Mac**.

To save a cutout, choose **Tools > Remove background**, process the image, then choose **Save PNG** and pick a location on your Mac.

The panel grows as you add content. Drag an edge to choose your own size for the current Launcher session. Use **Tools** for additional composer actions and check the destination below the input before sending. New replies start below their question. Scroll up to keep your reading position during a reply, or choose **Jump to latest** to follow new text.

The first message starts a conversation in your local history. After the current response finishes, use **Continue in Cove** to open that conversation in your default browser. Unsent follow-up text and attachments stay in the panel. Choose **New chat** in the panel to start a separate task.

### Ask Cove about selected text

Select text in an app such as TextEdit and choose **Services > Ask Cove**. If the service is hidden, look under **System Settings > Keyboard > Keyboard Shortcuts > Services**. You can also copy text and paste it into the panel.

The selection fills an empty draft for a new chat. If a draft or conversation is open, choose **Add to Current Draft**, **Start New Draft**, or **Dismiss**. The selection waits while an answer is running. Review the model destination below the composer and click **Send** when ready. **Only on this Mac** in **Tools** restricts the answer to an installed Cove local model.

### Capture a screen area

Choose **Capture Area to Quick Panel…** from Cove's menu bar, then drag around a word, a diagram, or part of a window. Press **Escape** to cancel. On first use, macOS may ask for Screen Recording access for Cove in **System Settings > Privacy & Security**.

The Quick Panel shows the selected area as a PNG attachment. Text recognized on your Mac goes into the editable message. You can correct the text, add a question, remove the image, or send just the image. An area with no recognized text still produces a screenshot. If a draft or conversation is open, choose where to add the capture. Nothing goes to a model until you click **Send**.

![Quick Panel with a screen capture and its recognized text ready to edit](images/quick-panel-screen-capture.png)

Choose a local vision model or an image-capable model on an OpenAI-compatible connection to send the screenshot. Each request supports up to four images, including images from earlier turns in the selected context. To use a text-only model or the NearAI preset, remove the image and send the text in a chat without earlier images in context.

Enable **Launcher Settings > Capture Area Shortcut: ⌃⌥⇧C** to open the same region picker with **Control-Option-Shift-C**. On a prepared screenshot attachment, choose **Analyze screenshot** to outline one visible label. On macOS 26 or later you can extract one table, edit its cells, and choose **Save CSV**.

### Bring in files, photos, and voice notes

- In Finder, select one PDF, PNG, TXT, or Markdown file and choose **Services > Ask Cove About File**. Cove previews the file in a Quick Panel draft and applies the normal attachment limits.
- Choose **Import from Photos…** in the menu bar and select one photo. In Quick Panel, add it to a draft for an image-capable model, extract its text, or remove its background. Local processing tools require a compatible installed model.
- Install a transcription model in **On this Mac**. Choose **Record Voice Note…**, grant microphone access when prompted, then choose **Stop Recording and Transcribe**. Review the editable transcript in Quick Panel. Use **Model Downloads** to see progress and stop downloads directly from the menu bar.
- From Terminal, pipe text into the bundled command with `/Applications/Cove.app/Contents/Helpers/cove draft < test.log`. Review the result before sending. The command accepts up to 60,000 UTF-8 bytes. If Quick Panel is full, make room and run the retry command printed in Terminal before the draft expires.

### Open a Mini App from Finder or in a Mac window

Select a `.coveapp` file and press Space to inspect its declared metadata and permissions. Double-click the file to open Cove's installation or upgrade review. From an installed copy in **My apps**, open it in a Mac window to use that copy and its saved data outside your Chat tabs.

## Connect a Provider

Open **Settings → Provider settings**, choose a Provider, enter its API key, click **Test connection**, choose a model target for initial setup, then click **Save Provider**. Testing or saving can send a short, fixed connection test to the model. The test excludes your draft and conversation history. A connection test alone does not save the key or profile. Provider Profiles describe connections; model targets belong to the Active Model Set. Setup initializes the chosen target only when no targets are selected. Saving Provider edits leaves an existing set unchanged; use the workspace's model controls to change its targets.

Custom Providers use OpenAI-compatible APIs and require HTTPS, except for loopback HTTP endpoints. The NearAI preset uses the fixed production endpoint `https://cloud-api.near.ai`; its availability and model catalog depend on that service. Existing NearAI staging presets resolve to production with their selected model and credential reference retained. Test the connection to check production access. Custom staging connections remain separate.

To add another connection, choose **New Provider**, then select **OpenRouter**, **OpenAI**, **MiniMax**, **TrustedRouter**, **Ollama**, or **LM Studio** under Connection type. Cove fills the connection defaults; test access, choose a model, and save. The cloud presets need platform API keys and use ordinary HTTPS/TLS inference in Cove. MiniMax shows publisher-listed models and checks access with a short chat request. Ollama and LM Studio default to a local server without a key: start that application and load a model first. If your local server requires a token, choose Bearer authentication and enter it. These presets connect to user-managed services; Cove's bundled local models remain in On this Mac.

See the [configuration reference](configuration.md#provider-profiles) for connection fields, generation parameter ranges and defaults, and local storage options.

macOS may request permission when Cove first reads an existing Provider Key or when its signing identity changes. Authorized keys are reused within the running Local Service. Catalog errors do not automatically retry on focus or reconnect. After granting access, use the explicit connection test to recover the catalog. Restart Cove after changing an existing key outside the running service.

## Install and use small local models

Open **Settings → On this Mac → Discover** to explore the local model catalog by task, language or name. Choose **Available in Cove** for models you can install here. **Explore only** lists external models in groups of six. **Files and requirements** shows limitations, files, runtime, license, publisher and sources. Manage or remove downloads in **Installed**.

Under **Filters → Mac memory**, choose the total memory shown in **Apple menu → About This Mac**. An **8 GB** selection shows models recommended for an 8 GB Mac. **16 GB+** also includes the 8 GB choices. These estimates assume one model running at a time. Other apps and larger inputs can increase memory pressure. Choose **Any memory** to remove this filter. The recommendations never block installation.

Combine memory with the file size and language filters, or sort each group by the smallest files first. Switching between Installed and Discover preserves filters while Settings stays open.

For local speech recognition, choose **Transcribe speech** in Discover. Install Whisper Tiny INT8 (103.6 MB), Whisper Base INT8 (160.6 MB), Whisper Small INT8 (375.5 MB), Whisper Medium Q5_0 (539.2 MB), or SenseVoice Small (239.5 MB). In **Tools > Transcribe audio**, select the model and choose a recording up to five minutes and 16 MiB. Supported browsers also offer **Record audio**. Review the transcript, then choose **Copy text** or **Add to draft**.

Discover shows downloads up to 6 GB by default. In **Filters → Model file size**, choose **Up to 2.5 GB** to narrow the list or **Up to 10 MB** to find tiny utilities such as language detection, portrait matting, or image classification. Sizes cover the selected files. The runtime and working memory require additional space. See [catalog source notes](local-model-catalog.md).

Install **BGE Small Chinese v1.5** (about 26.5 MB), then open **Search local documents**. Add text, code, or text-based PDF files, select up to four documents, and enter a query. Open a result to inspect its original line or page sections. Choose the results to attach and click **Use selected results in chat**. Only these selected sections enter the submitted prompt; selecting a remote Provider sends them to that Provider. Similarity scores rank results and do not establish answer accuracy.

After validating retrieval, install **Qwen2.5 0.5B Instruct** (about 491 MB) and select its **On this Mac** target in the workspace model picker. It uses ordinary chat, streaming, history, and Stop controls without a Provider Key. These two models run offline after installation on Apple Silicon Macs with macOS 13.3 or later. The small chat model is experimental and can invent facts, omit citations, or produce incorrect code. Its suggested use is short rewriting and extraction from supplied material, with outputs checked against the original. Its context limit is 4,096 tokens and output limit is 1,024 tokens; oversized input fails. It cannot use Web Research tools.

In **Discover**, choose **Reset filters** if it appears. This clears the search and all filters, including **Mac memory** and **Model file size**. Search for `Abliterated` to see all five variants or `Abliterated Q4_K_M` for the four larger models. Select **Download and install**, then choose **Use in this chat** on the model card.

To narrow the four larger models to the two 4B variants, set **Mac memory** to **8 GB**. See [the filtered results](images/local-model-memory.png).

These experimental text-only models run with thinking disabled. They may refuse fewer requests than the original models. Check factual claims and test generated code independently.

| Model | Quantization | Download | Suggested Mac memory |
| --- | --- | ---: | ---: |
| Qwen3 0.6B Abliterated | Q5_K_M | 444.4 MB | 8 GB+ |
| Qwen3 4B Abliterated | Q4_K_M | 2.50 GB | 8 GB+ |
| Huihui Qwen3.5 4B Abliterated | Q4_K_M | 2.71 GB | 8 GB+ |
| Qwen3 8B Abliterated | Q4_K_M | 5.03 GB | 16 GB+ |
| Huihui Qwen3.5 9B Abliterated | Q4_K_M | 5.63 GB | 16 GB+ |

On an 8 GB Mac, close memory-intensive apps before trying a 4B model.

All five share the 4,096-token context and 1,024-token output limits. See [ADR-0054](adr/0054-add-qwen3-abliterated-local-chat.md) and [ADR-0125](adr/0125-add-larger-abliterated-chat-models.md).

To create a picture, filter **Discover** by **Generate images**. Install **SD-Turbo** for general prompts or **LCM DreamShaper v7** for illustrations. Choose **Generate an image**, enter a description in English, and click **Generate image**. Choose **Save PNG** to keep the 512 × 512 result before closing the preview. Both run on Apple Silicon with macOS 15 or later.

For game sprites, choose **mini-pixel-art M-P1** for 16 x 16 items, **UbaNova-32** for 32 x 32 characters or buildings, or **Pixel32 Bilingual v3 Reflow** for 32 x 32 sprites from English or Chinese descriptions. M-P1 and UbaNova take short English prompts. The preview enlarges the pixels for review. **Save PNG** preserves the original dimensions and transparency. Sprite models run on Apple Silicon with macOS 13.3 or later.

For local image recognition, filter by **Work with images**, then install **SmolVLM2 500M** for short English descriptions or **InternVL3 1B** for Chinese and English questions. Select **Use in this chat**, attach a PNG, and ask about its contents. Installation includes the matching vision projector. These chat models require Apple Silicon with macOS 13.3 or later.

Discover also installs **Qwen2.5 1.5B Instruct** and **Qwen2.5 Coder 1.5B Instruct** (about 1.12 GB each), plus **Gemma 3 1B IT** (about 806 MB). All three use Q4_K_M weights with the same local context/output limits, streaming, history, and Stop controls. Gemma 3 1B accepts text only and retains the custom Gemma model license. Review and independently test generated code. See [ADR-0069](adr/0069-add-qwen15b-and-gemma-local-chat.md).

You can install and select each of the 16 text-only chat models independently. Installing a model leaves your current chat selection unchanged. Removing a model preserves saved answers and other installed models.

For a larger text model, open **Settings → On this Mac → Discover** and search for a model name. Install the one you want, then choose **Use in this chat**.

| Model | Download | Try it with |
| --- | ---: | --- |
| Qwen3.5 2B | 2.01 GB | Summarize Chinese notes in English. Cove disables thinking mode. |
| LFM2 2.6B | 2.11 GB | Extract names, dates and tasks from an update. Check the [LFM license](https://huggingface.co/LiquidAI/LFM2-2.6B-GGUF/blob/a759abdc5955d4ca97763e5cb7ff3940589ba898/LICENSE) before use. |
| Ministral 3 3B Instruct | 2.15 GB | Draft a short reply in the language and tone you specify. |
| Qwen3.5 4B | 2.29 GB | Compare two documents in different languages with thinking disabled. |
| Gemma 3 4B IT | 2.10 GB | Rewrite a paragraph for a new audience. The [Gemma terms](https://ai.google.dev/gemma/terms) apply. |
| Phi-4 Mini Instruct | 2.12 GB | Check a calculation or explain a short function. Verify the steps. |
| SmolLM3 3B | 1.92 GB | Draft in English, French, Spanish, German, Italian or Portuguese with thinking disabled. |

These downloads include text weights only. They share the 4,096-token context and 1,024-token output limits. Working memory varies by model and prompt. Check results against the source.

Downloads show progress, support cancellation, and verify pinned file sizes and SHA-256 hashes before installation. Removing BGE deletes its vector indexes but keeps original library documents for reindexing. Deleting a library document removes its original, vectors, and pending result attachments; copies already saved in conversations remain. Clearing chat data also clears the library and keeps installed weights.

You can choose up to 32 files for a library import; each selected file is processed in order, subject to the 32-document library limit. Stop cancels the current request and prevents remaining files from starting. Closing the document dialog cancels pending work and prevents late search-source results from entering another chat draft. Search still covers only the one to four documents you select.

For PDFs marked **PDF text update available**, open **Documents** and choose **Index again** to rebuild the index from Cove's saved original. Search again after the update to review the refreshed excerpts and page text. Selected Project materials are updated when you search them. Saved conversations continue to use the source snapshots captured when those turns were submitted.

For Japanese, choose **Speak text** in Discover and install **Supertonic 3 · Japanese** (398.9 MB). Open **Speech settings**, select a voice and click **Preview voice**. Automatic reading recognizes passages containing kana. Choose Supertonic under **Reading model** for kanji-only names or titles. Six speech bundles are available for Read aloud. See [local speech](local-speech.md). Unsupported catalog entries remain discovery-only. **View files** and **About this model** open external source websites. File sizes exclude runtimes and working memory. The discovery list itself works without a model-hub request. See [local inference acceptance](local-inference.md) for observed smoke-test results and their limits.

Hugging Face and publisher GitHub repositories provide the listed files. ModelScope is another hub to inspect individually; a matching name does not establish the same revision or artifact. Local tools can still supply results to a remote Provider when that Provider generates the final answer.

### Use local capabilities in a chat

**Tools** groups writing shortcuts, documents, images and PDFs, audio, and Mini Apps. Writing actions prepend an instruction to the current draft. Local file tools let you review their output before adding it to Chat.

Open **Tools > Search local documents** in the composer. If document search is not installed, download BGE in that dialog; your chat draft is retained. Select documents and search. The results show a short excerpt and the original page or line numbers. Open **View cited source sections** for the full passage. The actions at the bottom copy the selected text or add those sources to your chat draft. The execution line distinguishes **Search: On this Mac** from each answer destination.

Check **Hybrid search** to combine semantic ranking with English, Chinese and Japanese keyword matching. This also works in **Search project materials**. Try a whole issue ID like `COVE-128` or an amount like `12.50`. No additional download or reindex is needed. **Minimum similarity** filters passages before keyword matching, so lower it if an expected result is missing.

For longer documents, turn off **Hybrid search** and open **Filters → Approximate vector search**. Cove builds a local INT8 index the first time you search a document with more than 96 passages. It can miss matches. Smaller documents and documents with an unavailable index get a full scan. Turn the option off for an exhaustive search.

The labels distinguish exact identifier or amount matches, shared keywords and semantic matches. Scores still show the original embedding similarity. The optional Qwen3 reranker can reorder the first 20 candidates. If either ranking step is unavailable, Cove shows a notice and keeps the preceding order. Reopening the dialog restores semantic search.

**On this Mac** beside the model picker opens capability management. **Installed** shows downloaded tools and chat models; **Discover** includes additional candidates with their integration state. After downloading Qwen, **Use in this chat** explicitly selects its target without replacing the draft. Installing a model alone does not change your selection.

Turn on **Only on this Mac** to restrict new chat and answer-tool submissions to managed local models. Web search is suppressed while the restriction is on without overwriting its saved per-conversation preference; external webpage preparation is blocked, and an incompatible model selection disables sending while preserving the draft. Choose a local model or turn off the restriction. The Local Service independently validates the restriction, including retries of older answers; saved local-only batches retain their restriction even after the window toggle is off. Explicit model downloads still require internet. Existing Debate sessions have separate rules and are not changed by this chat control.

### Choose how Project materials are used

The Project editor offers **Always include** and **Search when needed** for each material. Existing sources remain Always include. Instructions, background, and Always include sources go to each selected model as before. Search-only materials are excluded until you open **Tools > Search project materials**, select documents, and attach chosen passages. Indexing is performed locally when needed. A material has one use at a time, avoiding automatic inclusion of both its full text and retrieved passages. The three-material/60,000-character project limit remains in effect.

Changing use clears that material's vector index and pending retrieval selections; already saved chat snapshots remain unchanged. Removing BGE removes all search indexes, including Project indexes, while retaining originals. Clearing chat history also clears indexes and the global library, while retaining live Projects, Project materials, and installed model weights.

## Chat and compare models

### Open Studio

Press **Command-K** or **Control-K** to open **Search**. The sidebar's **Studio**
button opens **Recent work**. Choose a tool on the left, or use the menu beside **Cove Studio**
in a narrow window. **Library** groups Canvas and Memory. **Explore** groups
Arena, Branches and Insights. **Temporary** opens a private local chat.

The shortcut returns to Search from other Studio tools, except Temporary.
Leaving Temporary clears the transcript, so switch tools explicitly there.

Type a phrase, keywords or an identifier such as `COVE-128`. English, Chinese
and Japanese searches work on this Mac without a model download. **All** also
finds projects and actions such as **New chat** and **Focus mode**.

- **Chats** searches titles and saved messages across projects in the current
  active or archived view. Select a result to jump to the matching turn.
- **Memory** and **Canvas** search your personal library and the current
  project. Results open the memory editor or the latest saved canvas. Paused
  and chat-only memories and earlier canvas versions are excluded.
- **Audio** searches the filenames and timed transcripts of personal recordings.
  Leave the query empty to browse them across projects.
- **Saved** restricts results to chats with highlights in this browser.

Use the arrow keys to move through results, Enter to open and Escape to return.
If keyword ranking is unavailable, Studio still shows literal matches.

![Studio with grouped tools and three saved memories](images/studio-library.png)

### Search in a full page

Choose **Search** in the sidebar. You can also choose **Open search page**
in Studio search or a document search dialog. Expanding document search
keeps your query, selected files, model, ranking mode and filters.

With an empty query, browse recent chats, active memories, canvases and
personal recordings. Type to rank matches. The compact rows show the source,
title, matching text and match type. Select a result to read the surrounding
messages or the current saved text. Use **Toggle preview** for a wider list.
On a narrow screen, **Back to results** returns to the same list.

Choose **Documents** or, in a project, **Project materials** to select files.
The file list and filters stay beside the results on wide screens. Choose
**Semantic**, **Hybrid** or **Approximate** and search. Expand a passage,
inspect its cited sections, copy the text or add the selection to a chat.

**Command-K** or **Control-K** focuses the search field. **Back to workspace**
returns to your draft. Queries stay out of the page address and are cleared
on reload.

![Cove Search showing matching passages and a canvas preview](images/cove-search.png)

#### Search a recording and jump to a passage

1. Open **Local tools → Find speech** and choose a recording up to 16 MiB and
   five minutes long. Enable **Include a transcript for each segment**,
   choose a local recognizer and run the tool.
2. Review the text and choose **Save recording and transcript** to keep a
   personal copy on this Mac. You can save up to 32 recordings.
3. Press **Command-K** or **Control-K** and choose **Audio**. Search for words
   from the recording. Open a match to seek to the start of that passage.
   Press Play to listen or select any other passage to jump there. Playback
   depends on browser support for the file format.
4. Use **Delete recording** in the timeline to remove the saved copy and its
   transcript. **Clear chat data** removes all saved recordings.

![Audio match with the timeline positioned at a passage](images/cove-search-audio.png)

### Review and steer a conversation

- **Review context → Compact history** prepares a new draft from original
  questions and selected replies. Pin a message to keep it in full, exclude
  repeats or edit the preview directly. Cove omits attached source text and
  web snapshots. Review the answer for quotations before sharing. If the
  selected answers have changed, reopen the preview.
- **Studio → Branches** compares the latest answers on related paths. Review
  both questions before merging the answers into a draft.
- During an eligible single-model reply, **Steer reply → Send next** queues a
  follow-up. **Redirect** stops the reply and resends the edited prompt in a
  new branch. Both can incur provider charges. **Stop & revise** keeps a note
  for review. Check the draft before retrying if the conversation or connection
  changed in another window. Choosing **Stay** after a navigation warning
  keeps the note for review and cancels automatic delivery.

### Review local tasks

Open **Settings → On this Mac** and choose **Install Cove Intent** to enable automatic draft suggestions.
The same controls are available under **Settings → General → Cove Intent**.
The model works offline after installation. **Uninstall** stops matching and
keeps your saved examples. Manual tasks and saved memories remain available.

Open **Tasks** in Chat or Quick Panel. In Focus mode, use **Tools → Tasks**.
Start with a draft or selected text,
choose a task, then review the working text and destination. Check the
amount, currency, time and wording after OCR or a local model step.
Translation marks changes to numeric values for review. Install
the matching Mini App separately. If its action is unavailable, keep the
text as a draft or open the App and enter the fields yourself.

Opening a text step can start loading the installed Qwen2.5 0.5B model
while you review the input. **Run on this Mac** starts processing.
Inline suggestions never load this model. For calendar tasks, check the
proposed start and duration before exporting. Missing or conflicting
fields require review. A time without a duration defaults to 30 minutes.

- **My skills** saves a trigger and up to eight steps. A match offers the
  recipe for review. It never runs it on its own.
- **Recall** searches visible memories and other active chats in the same
  project, or ungrouped chats when outside a project. Selected excerpts
  become editable copies. Review them before sending or saving.
- **Local suggestions → Settings** controls inline matching and the separate
  option to suggest new memories from drafts. **Improve** saves or resets
  examples for this scope. Leave all labels unchecked to hide automatic
  task and tool suggestions for that short draft in full Chat.
- **Local suggestions → Memories** shows active personal, current-project
  and current-chat memories. Use Studio to name, pause or resume shared
  memories. Deleting a chat removes its chat-only entries. Clearing all
  chats also deletes training examples. Saved skills and independent
  personal and project memories remain.

### Save and reuse memories

Open **Studio → Memory → New memory** or select a passage and choose
**Remember**. Review the text, name it and choose Personal or the current
project. Each memory holds up to 2,000 text units. **Add to draft** appends
a labeled, editable copy. Review it and the model destinations before
sending. Nothing is attached automatically. Edit, pause, resume or delete
memories from the same panel. Copies already placed in drafts or history
remain there. If another window changes a memory before insertion, review
the refreshed list and choose again. Use **Find related** to search active
memories on this Mac. Deleting a memory or canvas requires confirmation for
the displayed version. If it changes, review it and confirm again.

![A personal travel preference with controls to add, edit or pause it on a narrow screen](images/studio-memory-mobile.png)

**Studio → Temporary** uses an installed local chat model. The transcript
stays in this open panel and is sent to the local model on each turn.
Leaving the Temporary tab or navigating away from the page discards the
transcript and stops pending work. **Clear chat and restart** also clears
any unsent message. The chat excludes the workspace prompt, projects, memory
and ordinary history. The current transcript can
contain up to 32 questions and 128 KiB of text including earlier answers.

### Compare models

Use **Model & provider** to search configured catalogs together. Check the connection name when the same model appears more than once. The destination below the input opens the picker. **Review context** lists the recipients, selected history and included material. With web search enabled, check the separate search disclosure. If another window changes the search provider or request limit, Cove stops the submission and refreshes the settings. Review the updated destination before sending again. Enabling **Only on this Mac** blocks incompatible targets until you select a managed model. When a single compatible local choice is available you can switch directly from the warning.

Choose a model beside Send, or open **Compare** in the header to select up to four models. When several models are active, the model count beside Send reopens the comparison controls. Each answer retains its Provider Snapshot and available verification evidence. Select the answer you want to include in the next turn's context, or continue without an answer from that turn.

When answers are too narrow to fit side by side, use the model names above them to switch between replies. Reading a reply leaves the selection unchanged. Choose **Use for next turn** to include it.

![Side-by-side answers with independent controls for the next turn](images/chat-compare-replies.png)

After a comparison, the note above the composer identifies the reply included in context. The line below the input shows who receives your next message. Selecting a reply leaves those recipients unchanged. While Cove saves the choice or a skip, you can keep editing your next message. **Skip this turn** omits the question and its replies from subsequent context while keeping them in history.

If Cove cannot confirm the saved choice, choose **Refresh context**. Your draft stays editable and sending resumes once Cove can show the current selection. If a model becomes unavailable, **Choose model** targets the first unavailable model. To replace a different one, open **Compare** and select its replacement directly.

A submitted turn captures its context. Retrying a target uses that same saved context and attached source input. Later changes to an earlier answer selection do not rewrite a turn already submitted.

Provider-supplied reasoning appears in a **Reasoning** section above the answer. It starts expanded while text is streaming and automatically collapses when streaming ends, including while a private response is being verified. Saved answers start collapsed. Click **Reasoning** to expand or collapse it manually. Structured reasoning is saved locally and included in exports, separately from the answer; later turns send only the selected answer body. Responses beginning with explicit `<think>`, `<reasoning>`, or `<analysis>` blocks also support folding, while retaining their original body and context. Previously saved prose without reasoning boundaries cannot be separated automatically.

Model selectors include locally bundled brand icons, model names and identifiers, and available Provider catalog details: input/output USD prices per million tokens, context/output limits, and capability labels. Search by model ID, name, publisher, or capability. Missing details remain unavailable. The Provider supplies these labels. Cove accepts text and supports PNG input on compatible connections. Catalog prices are indicative and do not change your manually configured Generation cost estimates.

### Try Arena

Turn on **Blind comparison** in Compare or **Studio → Arena** and choose at
least two models. You can also switch between **Compare** and **Arena** above
an open comparison. This changes the viewing mode for the window.
**Personal picks** opens your ranking in Studio.

Anonymous answers appear in shuffled order until you pick
one or choose **Reveal models**. You can stop a single reply while the
others finish. Voting needs two complete answers. A reply with a failed
verification cannot receive a vote. Model destinations remain visible and a
reply can identify its author. Picks count toward your personal ranking in
this browser. **Your pick** marks the exact reply in the window where you
voted. After a retry or reload, **Picked model** identifies the model that
received your vote. Choose **Use for next turn** or skip the turn separately.

![Anonymous invitations with separate controls to vote and reveal the models](images/studio-blind-comparison.png)

After revealing replies, **Best of both** lets you add paragraphs from
multiple answers to the open canvas. **Differences** hides identical
paragraphs locally. **Draft differences** copies the replies into a question
for review. **Challenge** drafts a critique request about one reply.
Choose the recipients before sending any of this text.

### Explore interactive replies

With one model selected in a new browser chat, choose **Explore** below the composer. Choose an example to explore a budget, compare options, scale a recipe, study with flashcards, plan a trip or meeting, brainstorm names, write a letter, or explore a chart, timeline, flow or projectile simulation. Replace the selected topic and review the prompt before sending.

With **Visual replies** on, Cove gives eligible single models instructions for composing a visual answer. A read-only preview may appear while the answer arrives. Wait for the completed view before interacting. Models can also answer in Markdown. Cove still recognizes compatible tables, lists and schedules.

For example, drag a spending limit to compare it with the current plan. **Fit to limit** reduces the categories proportionally. Linked totals and charts update locally. **Text view** shows the original data and **Reset all** restores the starting values. **Copy view** copies the current results. When offered, **Draft follow-up** puts a snapshot in the composer for review and **Add to canvas** opens a working draft. Send or save explicitly to keep the result. Leaving the view discards unsaved adjustments. Avoid entering secrets in generated fields.

Try **Model a price** or **Compare scenarios** in Explore. When the model supplies linked controls, moving a slider can change several totals and filter a chart. Use the chart legend to switch series and **Explore data** to select a row with the keyboard. Some replies group views in tabs, sections, cards or steps.

- **Compare scenarios** lets you name and pin up to three combinations of values. **Apply** brings back the chosen controls. Use **Undo changes** or **Redo changes** to revisit edits.
- When a follow-up revises the same **Living card**, use the version menu or **Changes** to inspect the update. **Undo update** changes the displayed version. The original message stays in the conversation.
- **Immersive view** expands the reply. On a narrow screen, open **Conversation** for recent messages. **Review in chat** moves your question to the composer. Press Escape to leave the view.
- **Save state** keeps this version's values and pinned scenarios on this Mac. Choose **Update saved state** after further edits. **Forget saved state** removes the saved values and leaves your open view intact. Deleting the conversation removes these snapshots. If another window saves a change, you can keep your current work as a separate Mini App or choose **Load latest values** to replace the local edits.
- **Save as Mini App** keeps a separate copy of the visual and its current values in **Mini Apps → Saved from chat**. Deleting the chat leaves this copy in place. Open the app and choose **Save progress** to keep changes. Use the trash button in Mini Apps to remove it. The copy runs locally without a model or package permissions.

If a layout is incomplete or unsupported, read the surrounding answer and any fallback text. **View original JSON** exposes the source. Turning off **Visual replies** shows saved visual layouts as text and removes their extra instructions from new prompts.

Cove can show a short list of names as illustrated covers. Select one to read its description, save the idea or draft a follow-up about that choice.

![Three illustrated reading club names with Between Tides selected](images/chat-visual-ideas.png)

On a timed agenda, check off activities as you go. If meeting lengths are available, choose one to recalculate the schedule locally. **Original text** shows what the model wrote. In an ordinary Markdown reply the selection, timing and checkboxes reset when you leave the view.

![A meeting extended to 90 minutes with the first activity checked in dark mode](images/chat-agenda-dark.png)

These views depend on the question and the format of the completed answer. Complex lists and ambiguous schedules stay in text. Available follow-ups appear under the latest eligible reply. Clicking one appends an editable suggestion to the current draft. Only sending the draft contacts the model.

### Save answers and quotes

Choose **Save answer** under a reply or select a passage in the answer text and choose **Keep quote**. Open **Chat highlights** in the header to review saved answers, quotes and ideas in this conversation. **Quote in reply** adds the passage after any existing draft. Use **Remove highlight** to forget it. To select text in a visual reply, open **Original text** first.

![Chat highlights and the original passage on a narrow screen](images/chat-highlights-mobile.png)

Highlights use message references and text positions in this browser at the current Local Service address. They rely on the original conversation. The references are separate from timeline bookmarks and are omitted from backups and exports. Clearing site data removes them.

### Try interactive replies

Chat normally with one selected model. For eligible external models, Cove gives the model a compact optional UI format. Managed built-in local models and Providers advertising less than 8,192 context tokens receive no card guide. When a card fits the conversation, such as comparing a few plans or practicing a question, it may appear alongside the answer. Greetings, simple facts, and ordinary explanations should remain prose. There is no mode switch or template selection step. Whether a card appears depends on the selected model following these instructions.

Selecting options, revealing hints, and checking an answer do not call a Provider. Values save on this Mac. **Continue** sends the displayed selection and any question entered through **Ask about this**, using the current model and normal privacy requirements. Unrelated composer text and attachments remain unsent. **Expand** opens the same card with more space.

For an ordinary typed follow-up, the composer offers an unchecked **Include card** reference naming the latest eligible card. Current values save before Send or Review context, then travel with your question and any attached files. Check it when the question should use the card's current values; sending also saves and locks that card. Leave it unchecked for unrelated messages. A question can discuss unfinished choices or text; the card's primary Continue still validates required fields. Save failures preserve the draft and block sending. Discussion captures and locks the old card just like another conversation turn. This behavior also applies in the Quick Panel.

A submitted card becomes read-only. Retry reuses its saved interaction snapshot. Older or unselected answers cannot continue the current conversation. If another window changes a card, review the conflict and use **Reload and discard local changes** only when ready to replace your local choices. While a save is pending or has failed, keep the current window open until it is acknowledged.

Cards may also offer a draggable ranking with **Move up/down** buttons, labelled sliders with a live allocation total and remaining balance, or an editable text field alongside its immediate plain-text preview. Sliders support the arrow keys and plus/minus buttons. A negative balance explicitly shows the amount over budget; it does not silently change another value. **Undo** and **Redo** restore recent text edits in this window; **Reset** restores the card's starting values. These actions make no Provider request. Expand shares the current edits, and refresh restores acknowledged saves. Continue sends the current order, amounts, edited text, and registered allocation results to the selected model, then locks the submitted card.

Invalid or unsupported card output remains accessible through **View original JSON**. Matching and structured alternative-choice branches remain future work; ordinary conversation branching is available. Saved v1/v2 cards remain supported alongside v3 local-only cards. Pure reveal/recall cards can work without a Continue button. Wide-screen expansion opens a side panel; narrow screens use a dialog. During generation, UI payloads appear as a preparation status instead of scrolling JSON. Unsupported or incomplete cards keep the chat input usable, with readable fallback and optional original-source access. See [the original decision](adr/0063-add-json-interactive-chat-cards.md), [local editing extension](adr/0064-extend-interactive-cards-with-local-editing.md), and [visible follow-up context](adr/0065-include-visible-card-context-in-chat-followups.md), and [model input normalization](adr/0066-normalize-model-ui-and-bound-chat-overhead.md).

History keeps the full surrounding answer, typed question and attached document text; only the derived card summary is shortened. Small model-output delimiter mistakes may be repaired before strict validation. Initial Slider values are placed on a legal step, while malformed or unsupported output continues to fall back safely. See [bounded model input and preserved prose](adr/0067-preserve-chat-prose-and-bound-model-json-repair.md).

### Read mathematical notation

Assistant answers render inline math with `$...$` or `\(...\)`, and multiline display math with `$$...$$` or `\[...\]`. Long equations scroll horizontally inside the answer, including Model Comparison columns. Formula rendering and fonts work locally. Code, escaped delimiters, and ordinary currency stay literal; incomplete or unsupported formulas show readable source. Copying and exports retain the original LaTeX.

Prefer `\(...\)` when dollar signs are ambiguous with currency. Common notation includes fractions, Greek letters, vectors, matrices, and aligned equations. Formula rendering does not contact a Provider or a remote typesetting service.

### Faster model selection and reading

Open the model picker to search or switch between **All models**, **Favorites** and **Recent**. Use the star on a row to change a favorite without switching models. The star beside the picker applies to the current model. In a single-model chat, **Compare models** opens the comparison setup.

![Model picker showing search, a favorite and the current model](images/model-picker.png)

The filter button narrows the catalog by capability, minimum context, and maximum input/output USD price per million tokens. Missing Provider details do not pass the corresponding filter. Escape closes an open option list before closing the filter panel. Clear filters to return to the full list. In Model comparison, name and save a combination to restore its entire model set with one click. Favorites, recent selections, and named combinations stay in this browser profile. Storage restrictions can limit them to the current session.

Assistant headers show model identity and a short verification status. Click the model and Provider name to open **Response details** for performance, Provider/Privacy information, and full verification reports. Narrow screens also show the timestamp there. Verification problems remain visible before opening it.

Use **Copy answer** below a reply to copy its Markdown. Cove omits separate reasoning, interactive card definitions and App payloads.

Scrolling upward pauses following new responses. **Jump to latest** shows the number of answers updated while you were reading. Reasoning folds and stream layout changes preserve the current reading block where it remains available. Returning to the latest response or sending a new prompt resumes following.

### Follow up on a passage

Select up to 8,000 characters in a saved assistant answer to open **Explain**, **Give an example**, or **Ask about selection**. The action opens a side panel with a quoted passage and editable question; click **Send question** to contact your active models. **Ask about this** below an answer opens the same tool with its text (or an excerpt for longer answers).

The side question uses your active models, System Prompt, and generation settings. It starts a separate saved conversation with only the quoted passage, question, and source model identifier. It does not inherit or change the main conversation. Later questions use the separate side history; comparisons still need an answer selection or an explicit context skip before continuing. Side conversations remain available in local history. The main conversation and answer tools share Cove's one-active-Batch limit.

### Edit an answer in the workbench

Click **Edit in workbench** below a saved answer. If you have no working draft, choosing **Workbench** from Chat can also open the latest completed single-model text reply. For a comparison, choose **Edit in workbench** on the answer you want.

Switch between **Edit**, **Split**, **Preview**, and **Changes**. You can undo or redo edits, copy the draft, or download Markdown. The original answer, Provider context, and verification evidence remain unchanged.

![Workbench with the source conversation beside the draft preview](images/workspace-workbench.png)

Enter a **Revision request** to ask your active models to revise the draft. Select text in the editor to rewrite only that passage, or choose **Use whole draft**. The current draft and editing request are sent using your existing Provider transport. Review the proposed changes and click **Apply revision** to accept a model's result. A proposal cannot replace newer local edits made after its request.

Working drafts and up to 20 undo steps stay in this window's memory, including while the panel is closed. Save a canvas or download to retain a copy across reloads. Cove asks before replacing a changed draft and uses the browser's refresh/close protection where supported. Drafts are limited to 120,000 browser text units; supplementary Unicode characters count as two units. Revision requests and responses are saved as separate local conversations. Use **Answer tools** above the conversation to reopen the panel.

### Keep a canvas

Open **Studio → Canvas** or use the project home. Start with **New canvas**,
choose **Edit in workbench** under an answer, or select text and choose
**Add to canvas**. Adding text from a different chat or project starts
a new draft and asks before replacing unsaved edits. The original save
location remains available when you switch chats. **Split** shows the
editable text and its live preview.
HTML preview supports basic formatting and tables, omitting scripts, styles
and external resources.

![The workbench showing a combined weekend plan and its live preview beside the original replies](images/studio-canvas-split.png)

Choose **Save canvas** to name a personal or project copy. **Save version**
retains the last 12 saves. From **Open & versions**, choose an earlier
version to compare or restore to a draft. Save again to keep the restoration.
A reopened canvas starts ungrouped revision requests. Review the active models
before requesting edits.

Canvases and memories are stored in the local database separately from
chat history. Clearing history keeps them. Deleting or dissolving a project
deletes that project's canvases, versions and memories. If another window
changes these items, refresh the project and confirm removal again.

### Edit a prompt and branch

Click **Edit and resend** on a saved user message, edit the prompt, and choose which of your active models to run. **Send in new branch** creates a separate conversation with the saved context and exact attachments from that turn. It excludes the original answer and later messages; current System Prompt and generation settings apply. Earlier messages in the branch are independent copies, with verification evidence belonging to the original responses. The original conversation remains available. Sending or clearing your current unsent draft is required before editing another prompt.

### Wait and recover

If a selected catalog is unavailable, keep writing in the current window. **Refresh models** retries the affected connections. You can also choose an available model or open Provider settings. Check the recipients and press Send when ready. Refreshing the catalog does not submit the draft.

During generation, Cove shows elapsed time and the current stage. A prolonged quiet period offers stopping the attempt. Failure controls can retry the original target, choose a model for a future submission, edit/resend in a branch, or open Provider settings. Selecting a different model does not alter the model used by an ordinary retry.

### Response performance

Open **Response details** from the answer header to inspect total time, time to first text, input/output tokens, and output speed. Counts come from the Provider. Missing counts and older measurements are shown as unavailable. Private inference timings are measured in the browser and total time includes verification. Output speed uses the interval between first and last text chunks, so very short or buffered responses may have no useful speed measurement.

Optionally enter your Provider/model's input and output rates in USD per million tokens. Estimated cost uses those current rates and reported counts, excluding Provider-specific cache discounts and other charges. Rates stay in this browser; no pricing lookup or additional inference request is made.

### Focus and timeline bookmarks

After four turns, open **Outline** above the chat. It opens automatically
when returning after six hours. Chapters start after an hour away or five
turns. Mark decisions using the check circles, filter by **Decisions** or
jump to the original turn. **Continue** focuses the latest message.
**Edit & branch** starts a review of the latest eligible prompt. Your
reading position and decisions are references saved in this browser.
Search navigation takes priority over restoring a position.

The Continuum harbor changes with local time. Dark appearance keeps the
night scene. Disable **Chat motion** under **Chat appearance** to reduce
animation. Cove also follows the system reduced motion setting.

Click the four-corner button beside **Compare** to enter Focus. It hides the sidebar, compacts the header and composer, and gives replies more room. Exit Focus or press Escape to restore the previous layout. Escape closes an open preview or dialog first. Drafts, attachments, model selections, and active responses are preserved. Command-K or Control-K opens Studio search while keeping Focus active.

In Focus, open the **Tools** icon for **Attach files**, **Read webpage**, **Review context**, and local document search. The execution line and **Only on this Mac** control remain visible; focus or hover over the execution line for the processing notice.

The slim timeline on the right has one marker per user turn; the longer, darker marker follows your reading position. Hover or keyboard-focus a marker to preview its prompt and a short answer excerpt. Move into the card to save or remove a bookmark, or click a marker to jump to that turn. The card stays open while moving between the marker and its controls. On touch screens, tap a marker to open its preview and navigate.

Bookmarks save conversation/message identifiers only in this browser profile for the Local Service address. They survive reloads but are not included in database backups or conversation exports. Clearing browser data removes them. If storage is unavailable, the card reports that changes last for the current session only. Previewing and bookmarking do not contact a Provider or change later conversation context.

## Filter history

![History filter menu with synthetic conversations](images/history-filters.png)

Open the filter button beside **History**. Choose **All types**, **Chat**, **Browser** or **Debate** directly. **Last activity** offers All time, Today, Last 7 days and Last 30 days. Dates follow your local timezone and include today. The counts beside each type reflect the selected period and archive view. While searching, the heading shows the number of returned results.

Choose **Browser** for threads created in the Ask Cove extension. A globe and local activity time help distinguish threads with the same title. Renaming or archiving a thread preserves its type. Older extension threads with saved turns are recognized on upgrade. An older empty thread stays under Chat until the extension sends its first message.

![Browser history with an active type filter and a draft in the open chat](images/history-browser.png)

Select a group heading to collapse or expand its conversations. Changing a filter or search reopens matching groups. Remove one filter using its chip, use **Reset filters** to clear both, or clear the search field separately. The open conversation and draft stay in place.

Only the two filter choices are remembered in this browser profile for the Local Service address. Search phrases and conversation content are not stored with those preferences. Activity uses the conversation's existing update time, including completed model responses and Debate updates.

Debates show Running, Pausing, Paused or Stopped and their current round. The visible sidebar checks the Local Service for new Browser threads and Debate activity. Reading or filtering history does not start Provider work. Search matches Debate titles and the titles and saved message text of Chat and Browser conversations.

## Read webpages

Click **Read webpage** beside the attachment button. A URL already present in your message is offered in the dialog; you can also enter a public HTTP or HTTPS URL. Click **Read webpage** to contact that website and extract its readable text. Preview the source, enter your question, and send. The preview shows the final URL and read time. Answer citations open the saved source lines, with an option to open the original website.

Webpages and files share the four-source count and character limits below. A webpage response is limited to 4 MiB and fifteen seconds. Previews expire after fifteen minutes; remove an expired source and read it again. Removing a loading source cancels its request. Sources stay with your unsent draft and are discarded on confirmed navigation or reload.

The reader supports HTML and plain text available from a public URL. Pages requiring JavaScript, authentication, or access through a private network can fail. Failure details appear on the source card. Extracted text is sent to the selected Providers when you send the question. Original page bytes, source URLs, and text are saved locally with that turn, and retries and edited branches reuse that saved version. Markdown/JSON exports include the extracted text and webpage provenance.

## Ask about files

Attach supported files in the composer, preview the extracted text, and inspect the draft Provider context before sending. Previews are local and do not contact a Provider or save a draft. Navigating away or reloading discards draft attachments.

| Limit | Supported value |
| --- | --- |
| Files per turn | Up to 4 |
| Original file size | Up to 4 MiB per file |
| Formats | UTF-8 text, Markdown, code, text-based PDF, and PNG |
| PNG dimensions | Up to 8,192 pixels per side and 16,777,216 pixels in total |
| Extracted text | Up to 60,000 Unicode characters per file and 120,000 across attachments |
| Text lines | Up to 4,000 per text file |
| PDF pages | Up to 50 |
| Total application input | Up to 240,000 Unicode characters, including System Prompt and selected history |

Empty, unsupported, password-protected, scanned-only, and oversized files are rejected. For a scanned PDF, capture the passage on screen or run OCR on the document before attaching it. The selected model can have a smaller context window.

On submission, Cove saves the original bytes with the turn. Providers receive extracted text for documents and image input for PNGs. Comparisons, retries, and later selected context use the saved snapshot even if the original file changes on disk.

Open an answer's source citations to navigate saved lines or pages. Citations are navigation aids, not independent proof that a model's claim is correct. Original files can be downloaded from the saved source view. Conversation exports contain source text and metadata, but not original file bytes.

## Recover a model download

If a local chat, document search, or speech model cannot reach its source, choose **Network settings…** on the failed download, or open **Settings > Network**.

1. Use **System proxy** to follow macOS network settings, or choose **Manual proxy** and paste the HTTP or SOCKS5 address shown by your proxy app, including its port. Keep that app running. Proxy usernames and passwords are not supported.
2. Choose **Test connection**. Cove checks Hugging Face and GitHub using the current values without saving them or downloading a model.
3. Choose **Save settings**, return to **On this Mac**, and retry the download. Retry resumes a retained partial file when supported, then checks the complete file before installation.

**Direct connection** bypasses proxies for these downloads. Changes apply to the next download or retry without restarting Cove. See [download connection details](configuration.md#model-download-connections) for scope and storage.

## Appearance and local data

Use **Search settings** to find an option by name or task. For example, search for **pair** to jump to the Chrome extension or **proxy** to open Network. Select a result with the arrow keys and Enter. Esc closes the results first. Search uses built-in labels and keywords only.

![General settings with appearance controls and chat defaults](images/settings-general.png)

Changes to theme, skin and app suggestions apply immediately. Choose **Save settings** to apply edits to the System Prompt or model parameters. Switching sections keeps those edits while Settings stays open.

When you return to a window, Cove checks for preferences saved in another window. If both windows changed the same chat default, choose **Keep my edits** to keep editing your draft or **Use saved values** to adopt the saved change. Save your remaining changes when ready.

Settings offers Continuum, Blueprint, Studio, and Grove workspace skins, with Light, Dark, and System appearance. Skin choice is saved in the browser for the Local Service address. Toggle light and dark appearance at the bottom of the sidebar or in the header when the sidebar is hidden. Continuum shows a daylight or moonlit lighthouse in an empty chat.

Open **Settings → General → Chat appearance** to preview the answer font, reading width, message bubble color and background. **Visual replies** and **Follow-up suggestions** are enabled by default and can be turned off independently. These choices are saved in this browser.

Cove uses local templates for follow-up suggestions by default. Turn on [**Predict with the chat model**](images/chat-follow-up-settings.png) to allow one extra request to the same model after eligible single-model replies. The request uses up to four recent exchanges and may cost extra. You can use this feature without installing Cove Intent. Turning off **Follow-up suggestions** also resets the model option.

Hover over **Tab** to see where a suggestion came from. Press Tab to insert it as an editable draft or Esc to dismiss it. For NearAI Incognito and Chutes, accepting a draft leaves the gateway-only reply out of future chat context. Choose **Skip this turn** before sending the draft.

Search, pin, archive, rename, or export conversations from the workspace. Cove stores history, settings, and attachments in SQLite under `~/Library/Application Support/cove/` by default. Cove does not encrypt its local database or exports. Follow the [backup and restore steps](#install-and-upgrade) and protect backups like the original data. A database backup does not include Provider Keys stored in Keychain.

Search matches titles and saved user/assistant text, including Unicode content, within the current active or archived list. Message matches show a short excerpt; selecting one opens its originating turn. Up to 50 conversations are returned per search, so refine broad queries. Search stays on your Mac and does not send content to a Provider.

Updated builds index saved message text locally; the first launch after upgrading builds that index for existing history. For larger histories, use at least three characters to benefit from indexed phrase matching. Shorter queries remain supported through a local scan.

![Local history search showing a matching message excerpt and its conversation, using synthetic content](images/history-search.png)

Switching conversations, changing the archive filter, or starting a new chat asks before discarding unsent text or attachments, including files whose preview is still loading. Stay keeps the current draft; Discard and continue completes navigation. Browser navigation also requests confirmation for an unsent draft where supported. Drafts are held in memory rather than saved to browser storage.

Markdown exports group comparison answers with their user turn and identify the Selected Answer, an explicitly context-skipped turn, or an unresolved comparison. Labels describe saved state at export time; they do not change the immutable Context Snapshots of already submitted turns. Other completed answers and saved source snapshots remain included.

Deleting a conversation or clearing history removes its saved attachment records. It does not delete exported files, backups, or copies retained by a Provider. See the [privacy model](privacy.md) for storage, network destinations, and verification limits.

## Get help

Start with the [FAQ and troubleshooting guide](faq.md) for installation, Keychain access, unavailable models, and Local Service recovery.

Read the [beta release notes](releases/0.1.0-beta.32.md), use [GitHub Issues](https://github.com/tokenfunplus/cove/issues) for reproducible problems, or join the [Cove Discord community](https://discord.gg/7jdddhG8ZG) for setup discussion. Include the app and macOS versions in bug reports, and remove credentials, launch URLs, and private content from diagnostics.

## Let a model search the web

Click the globe beside Send to turn Web search on or off for the current conversation. New conversations start off. If no default search key is configured, Cove opens Settings → Web search and preserves your draft. Choose Tavily, Linkup, or Exa, enter a key, and use **Test and save**. Key testing makes one search request. The current conversation enables Web search after successful setup; close Settings and send your question.

With the toggle on, models can search, read public HTML pages, or answer directly. Each model attempt defaults to three search requests, five page reads, five results per search, eight total tool calls, and a ninety-second web phase. Settings groups the search connection and per-model request limits separately. Expand **Advanced settings** for search depth, result counts, tool limits, timeout, and domain filters. Four comparison models can use up to twelve searches with defaults. Failed requests count, cached results do not; request limits do not represent a billing-credit cap. Retries start independent budgets. Stop cancels active web requests. The existing overall Generation timeout still applies.

Answers link to saved source sections and list resolvable citations under **References**. Click a title for the saved excerpt or page; **Original** opens the source website. **Web research** shows queries, page reads, cache hits, errors, and usage when the search service reports it. Search excerpts are labelled separately from retrieved pages. If no tools were used, the answer says Web search was available and unused. Sources are retained with history, retries, branches, and local exports.

Web search requires native tool calling support from the chosen model. A rejected or incompatible tool request fails visibly; turn the toggle off or choose another model. Cove does not silently switch search Providers. Search queries go to the selected search service outside NearAI encrypted inference. Dynamic JavaScript rendering, signed-in pages, and private network addresses are not supported. Continuous Debate and answer-tool side conversations do not inherit the main chat toggle. The composer toolbar uses icons for **Attach files**, **Read webpage**, and **Review context**; hover or focus an icon for its label. Manual **Read webpage** remains available through the link icon.

## Reuse project background

Open **Projects** in the sidebar and choose **New project** to save a name, Project Instructions and Project Background. Instructions guide the model; background is reference data. Save changes before adding fixed files or public webpages. The editor previews extracted source sections. Each Project supports three materials with 60,000 extracted characters in total, leaving capacity for at least one new turn source under the existing attachment limits.

Use a conversation menu's **Move to project** action to move an existing Conversation. Global **New chat** creates an ungrouped conversation; **Start chat** in a project home creates one in that project. Sidebar History and its search show only ungrouped chats. Moving preserves existing history, including anything previously stated about another Project; it changes project input for new turns only. Branches inherit their source conversation's current Project. Side conversations derive membership from the conversation containing the quoted answer. Debate history supports grouping, while Debate model inputs continue using its existing rules.

The composer shows a collapsed context summary for assigned chats; expand it for remaining source capacity. **Review context** and **Review project context** show exact input and character counts for instructions, background, sources, history and the current question. Project content goes to every selected model on each turn. A project edit racing submission preserves the draft and refreshes project information; review and send again. If the complete context exceeds 240,000 characters, use **Continue in a new conversation** to carry the draft and attachments into a fresh chat in the same Project without sending automatically.

A saved turn keeps its original project snapshot for retries, source citations, downloads and exports. Changing background or removing a fixed source affects future turns; historical copies remain. **Dissolve and keep conversations** moves current members to Ungrouped. **Delete project and its conversations** deletes current members after stopping their work. Both confirmations explain historical copies that remain in other Conversations. Clearing chat history preserves live Project settings and materials, while clearing their vector indexes.

### Project navigation

The sidebar History and conversation search show ungrouped chats. Open Projects to find project chats, including archived chats. Conversation actions are available from each project chat row and from the project breadcrumb toolbar while reading a project chat. Moving a chat back to No project makes it appear in ordinary History again. The current destination cannot be submitted as a move. If membership changed elsewhere, use **Refresh current project**, review its current location, then choose and submit a destination again.

Use the project card or project home’s **⋯** menu to edit, dissolve, or delete a project. **Dissolve project** keeps its conversations and moves them to Ungrouped; **Delete project** permanently removes its current conversations after confirmation. Historical snapshots in surviving conversations remain available.

Use **Search projects** to find a project. On its home page, **Recent chats** includes a search field for that project's chats. **Shared context** groups instructions, background, files and webpages. Choose **Canvas** to open the project's saved drafts.

Type a question above **Recent chats** and choose **Start chat** to carry the draft into a new project chat. Review model choices and use Send there. Project-home drafts stay in this window when you browse between projects.

![Project home with a pinned conversation](images/projects-home.png)

![Project home on a narrow screen](images/projects-home-mobile.png)

### Read answers aloud

Open **Settings > Speech** to choose where to read answers aloud. For offline reading, install a voice in **On this Mac > Discover > Speak text**. You can [configure voices](local-speech.md#cloud-voices) for ElevenLabs, AnyToSpeech or Fish Audio before connecting. Test and save the key to preview a voice, then save your speech settings to activate it. Previews go to the named provider and may incur charges.

Click the speaker below an answer or select a passage. Cove asks before sending text to a cloud provider. Select **Don't ask again** and confirm to remember that provider for future readings. Restore the prompt in **Settings > Speech**. Local-only answers stay on this Mac. Seek by time or sentence, replay and export WAV, MP3 or M4A from the player. In **Settings > Speech**, save voice presets and choose whether to read new answers after completion or as they arrive. Automatic cloud reading needs separate approval. See [Speech](local-speech.md) for key permissions, per-language voices and Debate reading.
