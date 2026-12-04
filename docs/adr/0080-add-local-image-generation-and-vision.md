# Add local text-to-image tools and vision chat

Accepted on 2026-12-02. [ADR 0083](0083-add-local-pixel-models.md) extends the runtime and PNG dimensions for pixel-art models.

This extends the managed model registry in [ADR 0048](0048-add-managed-local-inference-and-document-retrieval.md) and supersedes the file-size ceiling in [ADR 0069](0069-add-qwen15b-and-gemma-local-chat.md) and the blanket exclusion of bundled local models from PNG input in [ADR 0078](0078-import-screen-regions-into-quick-panel.md).

| Model | Local use | Verified download |
| --- | --- | ---: |
| SD-Turbo Q4_0 | Text to image, Euler ancestral sampling | 1,847,909,248 bytes |
| LCM DreamShaper v7 F16 | Text to image, LCM sampling | 2,134,675,232 bytes |
| SmolVLM2 500M Q8_0 | English image descriptions and questions | 545,593,888 bytes |
| InternVL3 1B Q8_0 | Multilingual image descriptions and questions | 1,007,774,400 bytes |

Discover offers a dedicated image generation task and retains the smaller download filters up to a new 2.5 GB ceiling. Each tool or chat target has its own install and removal controls. A vision installation atomically publishes both GGUFs after verifying each digest. The language model and its matching projector are verified again at worker startup. Each saved Provider Snapshot identifies the projector as well as the model.

The normal attachment and Selected Answer context paths deliver PNG pixels to local chat targets that explicitly advertise image input. The same check applies to all comparison targets, retries and historical images. The local inference minimum for vision chat is macOS 13.3 on Apple Silicon.

An authenticated image request accepts a model ID and a description of up to 1,000 characters. Chat delegates inference to the managed runtime. A one-shot worker receives the prompt on standard input and returns one 512 × 512 PNG on standard output. It uses four sampling steps and the model-specific sampler. The signed package includes the image worker, a pinned stable-diffusion.cpp library and its notices. Its deployment target is macOS 15 on Apple Silicon.

Image generation shares the cancelable native inference lease with local chat and embeddings. Closing the dialog, stopping the request, service shutdown or the five-minute deadline cancels the worker. The browser holds the preview until the dialog closes. Save PNG exports the image. There is no database migration.

Installed browser Apps can request these two local operations under independent
`images.recognize` and `images.generate` grants. A trusted foreground dialog
owns model and file selection. Recognition returns only the user-approved answer.
Generation returns the approved PNG. Both are transient. The Local Service
checks the installed copy, release generation and settings revision before
inference and before returning the result. Sharing checks authorization again.
While the host displays an image review, it pauses the action deadlines in that
App frame. After sharing, cancellation or review expiry, actions have the time
remaining from their original 30-second budget. Closing the App document ends
its pending actions and reviews. Closing the dialog cancels inference. See [ADR 0079](0079-add-user-mediated-app-host-tools.md)
for the foreground host-tool lifecycle.
