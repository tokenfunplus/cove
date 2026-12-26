# Compose reviewed local tools

This decision extends [ADR 0079](0079-add-user-mediated-app-host-tools.md)
and [ADR 0081](0081-add-offline-file-processing-and-multilingual-retrieval.md).
It preserves the existing generation lifecycle and the default document
search order.

## Decision

Users can run a local tool from Discover, Installed or the Chat tools menu.
The foreground dialog keeps the input and result while open. A user can
choose a compatible next step, export a result or insert reviewed text into
a draft. Each model has an explicit download with a pinned revision and
SHA-256 checks. The host also offers the exact OCR or transcription
companion when the user enables text extraction.

An installed Mini App can compose the same operations with SDK 1.23.
Each method has a separate manifest capability and grant. The active page
or panel supplies bounded literal inputs or asks Cove to show its picker.
Cove displays the input, runs the requested operation on explicit approval
and shows the result. A second explicit action shares that result with
the requesting document. File paths, file handles, credentials, raw picker
input and model identifiers stay in the host. A corrected page or cleaned
recording can contain nearly all of the original information. The host
labels the recipient and lets the user review the output before sharing.

The service checks the enabled copy, generation, settings revision and
grant around inference. The host rechecks on share. A hidden workspace,
expired request or replacement document loses the pending review. The
container verifies the recipient document before forwarding the result.
Saved inline views and paired phones cannot invoke these operations.
The App sandbox permits data URLs for media playback alongside packaged
media. Network, frame, worker and direct device permissions stay unchanged.

## Runtime and storage

The HTTP layer adapts authenticated requests. Chat delegates processing
to the local model manager. Persistence manages installations. A bounded
worker invocation reads private temporary files under one model lease.
The processing worker handles ONNX vision and audio. The pixel worker
reuses its tokenizer and ONNX library for the SigLIP text tower. The
reranker uses the managed llama.cpp runtime. The host releases the lease
before user review. Results do not create a chat turn or persistent index.

Image and description embeddings share a 768-dimensional normalized space.
Document search retains its independent 512-dimensional index. If requested,
the reranker orders up to 20 eligible passages after the similarity cutoff
and before section deduplication. Search keeps the original scores and
citation identities. A failed optional rerank returns the original order
with a notice. Cancellation stops the search. Direct SDK ranking reports
failure so the caller can decide what to do.

See [authoring](../browser-app-authoring.md#compose-local-tools-sdk-123)
and [model acceptance](../local-inference.md#reviewed-local-tools).

## Optional system speech timing

Find speech can use an installed macOS Speech language to return approximate
word intervals. This option also works without any Mini Apps installed.
The foreground tool requests available languages separately from ordinary
model discovery. A bundled helper checks installed languages again before
analyzing the selected file on device. This path uses the existing tool
lease, private temporary input, cancellation and 2 MiB output limit.
System speech can time individual characters, so a five-minute recording
allows up to 6,000 word intervals. Managed voice activity detection keeps
its 1,500-segment limit. System word timing requires
macOS 26 and does not download language assets or fall back to a network
service. Older systems retain the managed transcription choices.

An App may ask for transcription through its existing `local.segments`
grant. Only the user in Cove can select a system language, start the
operation and share the reviewed intervals. The App receives neither the
list of languages nor the transcriber identifier.
