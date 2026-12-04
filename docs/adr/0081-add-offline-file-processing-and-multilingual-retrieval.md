# Add offline file processing and multilingual retrieval

Date: 2026-12-03

This extends [managed retrieval](0048-add-managed-local-inference-and-document-retrieval.md),
[PDF extraction](0062-improve-pdf-extraction-and-local-search-review.md), and
[Mini App host tools](0079-add-user-mediated-app-host-tools.md).

| Model | Tool | Verified download |
| --- | --- | ---: |
| Whisper Small INT8 | Audio transcription | 375,485,327 bytes |
| PP-OCRv6 Small ONNX | OCR for images and PDFs | 31,190,469 bytes |
| Qwen3 Embedding 0.6B Q8_0 | Multilingual document search | 639,150,592 bytes |
| BiRefNet Lite FP32 ONNX | Foreground extraction | 224,005,088 bytes |

All four are optional installs in **On this Mac > Discover**. The registered
revisions, byte counts and SHA-256 values pin every downloaded artifact. Whisper
and OCR install their companion files as one bundle. Inference runs on Apple
Silicon with macOS 13.3 or later. Packaging signs the processing worker and
reuses the speech package's ONNX Runtime and sherpa-onnx libraries.

Chat adapts explicit requests to the existing model manager. A one-shot worker
shares the local inference lease with chat, embeddings and diffusion. The
service uses owner-only temporary inputs, checks model integrity at startup and
removes temporary inputs when the operation exits. Closing or stopping the
dialog cancels active work. Standalone output stays in the review dialog until
a user copies it, adds text to a draft, saves a PNG, or shares it with an App.

Whisper accepts supported audio files up to 16 MiB and five minutes. Hosts that
support MP4 recording also offer a foreground microphone button. The worker
decodes to mono 16 kHz and transcribes bounded segments. Language can be inferred
or explicitly set to Chinese, Japanese or English. BiRefNet returns PNG with
alpha and keeps the original aspect ratio within 2,048 pixels per side.

On 2026-12-04, Whisper Tiny INT8, Whisper Base INT8 and SenseVoice Small
became optional transcription bundles. The user can select a model in the
transcription dialog, including during Mini App review. Opening a model from
Discover or Installed selects that model. Existing Mini App host requests
without a model ID still use Whisper Small. The existing audio limits and
review steps apply to all models. Whisper Medium Q5_0 adds a single
539,212,467-byte multilingual GGML file with its tokenizer. The same processing
worker uses a statically linked whisper.cpp 1.9.6 CPU backend for this format.

OCR processes PNG, JPEG and PDFs up to 4 MiB. PDFs can have up to 50 pages.
From the library, **Run OCR on imported PDFs** explicitly chooses raster
extraction. The stored source keeps the original bytes, page IDs and
`cove-ppocrv6-small-v1` extraction provenance. Ordinary PDF imports use the
existing text parser. OCR runs separately from Quick Panel screen capture.

Qwen3 uses last-token pooling, a retrieval instruction on queries and the first
512 dimensions of its Matryoshka embedding, normalized after truncation. Each
library document or searchable Project material retains one active index.
Choose an installed model and explicitly reindex documents to switch. Existing
BGE indexes still use their own model hash. Removing either model clears the
matching indexes and draft source tokens while retaining originals and saved
Chat snapshots. No schema migration is needed.

The Mini App SDK 1.5 adds separately granted, foreground file tools. The host
chooses files or records audio, checks the current copy and grant, and reviews
output before sharing it. The App receives approved text or a transparent PNG.
