# Import screen regions into Quick Panel drafts

Users can ask about a word, a diagram, or any visible region by invoking **Capture Area to Quick Panel…** in the Launcher. The macOS region picker determines the pixels to capture. The Launcher requests Screen Recording access on invocation and runs Apple Vision on the selected PNG. The clipboard and a vision model are unnecessary for text recognition.

This extends [selected text imports](0061-import-macos-content-into-quick-panel-drafts.md). A single pending import carries the PNG and editable text to the trusted Quick Panel page through the existing argument-bound bridge. An empty recognition result still produces an image attachment. Existing drafts and active Generations use the same explicit review and queue rules as Ask Cove. A user can remove the image, edit the recognized text, add a question, or send only the image.

This also extends [source document snapshots](0025-snapshot-local-source-documents-for-file-chat.md). On explicit submission, compatible OpenAI-style chat Providers receive PNG pixels as image input. Text document attachments continue to supply extracted text. A PNG uses the file size and attachment count limits of file chat, with a maximum of 8,192 pixels per side and 16,777,216 pixels total. Each request accepts up to four images across the new turn and selected history. The accepted turn owns the image bytes, content hash and raster dimensions. Retries and selected history use the saved image. Conversation exports include image metadata and the submitted message text.

The NearAI preset and bundled local inference currently accept text. Chat rejects requests containing images for these targets before starting a Batch. Users can opt into sending just the recognized text by removing the screenshot.

SQLite schema 33 supports a user message with an empty text body when it contains an image. The migration updates history search for these messages and retains existing conversations and indexes. Older services reject the newer database version.

[ADR 0080](0080-add-local-image-generation-and-vision.md) extends PNG admission to managed local vision chat models.
