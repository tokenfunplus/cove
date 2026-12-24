# Local inference and retrieval acceptance

On this Mac offers BGE Small Chinese v1.5 Q8_0 for local document search and twelve offline text-only chat models. The [model catalog](local-model-catalog.md) lists their downloads, sources and licenses.

Model downloads use pinned Hugging Face revisions and SHA-256 verification. The registry is in `services/local-service/internal/localmodels/models.go`; runtime archive integrity is pinned in `scripts/prepare-inference-runtime.mjs`. See [ADR-0048](adr/0048-add-managed-local-inference-and-document-retrieval.md), [ADR-0054](adr/0054-add-qwen3-abliterated-local-chat.md), and [ADR-0069](adr/0069-add-qwen15b-and-gemma-local-chat.md) for lifecycle, storage, and compatibility decisions.

The optional native inference runtime requires an Apple Silicon Mac running macOS 13.3 or later. `make build-service` prepares the runtime before building the service. `COVE_INFERENCE_RUNTIME` can select a developer-built helper; it is a process configuration value, never a browser setting.

## Local image models

SmolVLM2 500M and InternVL3 1B accept PNG attachments through the local chat provider. SD-Turbo and LCM DreamShaper v7 use a separate image worker on macOS 15 or later. For development, `make build-image-runtime` prepares that worker. The Local Service also accepts an explicit `COVE_IMAGE_RUNTIME` executable. See [local image generation and vision](adr/0080-add-local-image-generation-and-vision.md).

In a disposable service on an Apple Silicon Mac on 2026-12-02, each image model generated and exported a 512 × 512 PNG through the browser. A local-only Chat submission attached the SD-Turbo image of a red apple. SmolVLM2 identified the apple and its color in English, and InternVL3 did so in Chinese. Both saved answers included the expected projector digest.

## Observed acceptance results

On 2026-11-21, real downloads and native inference passed the retrieval gate before the offline-chat gate on one Apple Silicon development Mac:

| Check | Observation |
| --- | --- |
| BGE verified download | 26,472,640 bytes; 2,114 ms |
| Chinese paraphrase retrieval | Recall@3: 12/12 queries |
| Returned citation sections | 96/96 exactly matched original source sections |
| First BGE load and embedding | 8,121 ms |
| Indexing / mean warm query | 117 ms / 1 ms |
| Explicit document scope and deletion | Passed |
| Qwen verified download | 491,400,032 bytes; 19,089 ms |
| Chinese extraction, rewriting, and explanation smoke checks | 3/3; 17 streamed text deltas |
| Qwen cold load / first text including load | 961 ms / 1,149 ms |
| Stop after first text | 9 ms; worker exited |
| Qwen worker peak resident memory | 690,913,280 bytes (approximately 659 MiB) |
| Saved Chat generation lifecycle | Passed |

These are small synthetic fixtures, not a representative retrieval or Chinese-language benchmark. Recall counts the expected document among the top three hits. Citation fidelity checks source identity and exact original sections, not the truth of model claims. Download times depend on the network; repeat runs use installed weights. Cold load means a new worker with existing weights and may benefit from operating-system caches. Peak resident memory is the operating system's per-process high-water mark after worker exit; it does not measure total GPU or system memory.

A final run with installed weights and warm operating-system caches also passed both gates: BGE load and first embedding took 372 ms with 150,568,960 bytes peak resident memory (approximately 144 MiB); Qwen load took 520 ms, first text arrived in 544 ms, Stop took 6 ms, and peak resident memory was 693,485,568 bytes (approximately 661 MiB). These repeat measurements illustrate cache sensitivity rather than replacing the first-run observations above.

WebUI verification imported a Chinese sample, selected it for search, opened the exact original lines, attached the results, and saved an offline answer with its source snapshot. Qwen correctly answered that the sample retained backups for seven days, but omitted the requested inline citation. The saved Sources control still opened the original lines. This is a known small-model instruction-following limitation; source fidelity checks must not be described as guaranteed model citation compliance. WebUI streaming and Stop were also exercised with a longer response.

Broader interactive checks on 2026-11-22 exposed incorrect factual answers and structurally incorrect code. This 0.5B model has not met acceptance for reliable factual question answering or coding. The three Chinese smoke checks establish only basic extraction, rewriting, and explanation behavior; they are not a general language-quality pass. The catalog and managed Provider description label the model experimental and narrow its suggested use to short rewriting and extraction from supplied material.

The initial native inference checks did not exercise the browser's offline state. A subsequent regression reproduced TanStack Query pausing loopback reads and commands when internet connectivity was lost. [ADR-0049](adr/0049-keep-loopback-requests-active-without-internet.md) fixes that scheduling policy. Automated workspace checks now cover opening while offline and receiving a browser offline event during streaming, including sending and stopping local Qwen work. These use simulated browser connectivity events; they do not toggle the host's network interfaces.

## Main sync verification

On 2026-11-22, the local-model changes were reapplied to main at `c58f325`, retaining Projects and their immutable context snapshots. [ADR-0052](adr/0052-combine-projects-and-local-model-storage-migrations.md) moves the library migration to schema 25 and preserves the earlier local-only schema-23 preview layout. Upgrade regressions cover that preview and mainline schema 24; the running preview also upgraded with its recorded conversation, message, Batch, library, and chunk counts unchanged and SQLite integrity intact.

Post-sync checks passed `make check`, 469 Web tests, nine contract tests, 48 script tests (one optional DMG test skipped), and the full Go race suite. Repeated native gates using installed weights and an unreachable external proxy returned Recall@3 of 12/12 and exact source sections of 96/96. Qwen passed the same three limited Chinese smoke checks with 17 text deltas, 716 ms to first text including load, and an 8 ms Stop. These remain synthetic smoke observations, not general quality acceptance.

A separate disposable service staged in the package's `Contents/Resources` layout found its sibling inference runtime without `COVE_INFERENCE_RUNTIME`. Fresh authenticated install commands downloaded and verified BGE (26,472,640 bytes) and Qwen (491,400,032 bytes), with progress observed for both. After restart with an unreachable external proxy, API checks passed local Provider discovery, document import/index/search, original-section selection, Qwen chat with Project context and retrieved sources, saved answers/source snapshots, and model removal with originals/history retained as specified.

WebUI checks confirmed the Projects directory, the 27-entry catalog, and both installed models after the preview upgrade. The native Swift test target still failed before running tests because the host Command Line Tools could not link the SwiftPM `PackageDescription` manifest. The relocated service/runtime checks do not replace a built Launcher, signed/notarized DMG, or full package acceptance.

## Product integration verification

On 2026-11-22, [ADR-0053](adr/0053-integrate-local-capabilities-into-chat-and-projects.md) integrated local capabilities with the composer, model selection, Installed/Discover management, Project materials, and the Only on this Mac execution policy. Schema 26 preserves existing materials as Always include and existing Batches without the new policy. The running preview upgraded with its recorded conversation, message, Batch, library, chunk, Project, and material counts unchanged and SQLite integrity intact.

Checks passed `make check`, 474 Web tests, nine contract tests, and the full Go race suite. A final API race run covers preservation of the execution policy in create, saved-Batch, and conversation responses. After the final interface adjustments, another 111 focused Web tests and the Web production build passed.

A disposable service in the package's `Contents/Resources` layout used the bundled native runtime without an override and an unreachable external proxy. It passed Project-scoped indexing and retrieval, exclusion of Search when needed materials from fixed context, exact original-section selection, Project-bound source preparation, local Qwen generation with a saved local-only policy, rejection of Web research under that policy, and preservation of old context snapshots after changing material usage. This checks the native service and runtime; it does not replace full Launcher or DMG acceptance.

WebUI checks exercised the Installed hub, Use in this chat, preservation of an unsent draft, the composer Tools entry, and the execution-location indicator. Interaction tests additionally cover installing BGE from document search without losing the draft and blocking remote generation or webpage preparation under Only on this Mac. The policy applies to Chat and Answer tools; catalog downloads still require internet access. The catalog retains 27 discovery entries, with only BGE and Qwen integrated for installation and execution in Cove.

## Qwen3 Abliterated trial

On 2026-11-22, the publisher's Q5_K_M file was downloaded at revision `92351f431cfdd36f71149aaf072a6490a68e144e`. The 444,415,104 bytes matched SHA-256 `5f850d7369a02a318da85cf9b5deac9ab3f2f1cfe01f4ba48b68f6f7a72db87b`. The verified weights were staged in a disposable data directory for native checks with an unreachable external proxy.

The same three limited Chinese smoke cases passed, producing 21 streamed text deltas. A fresh worker loaded in 1,649 ms and returned its first text in 1,774 ms including load. Stop took 9 ms; peak worker resident memory was 1,075,691,520 bytes (about 1.08 GB). Weights were already staged, so this run does not measure download or first-ever filesystem-cache latency. These synthetic checks do not establish general answer quality or the effectiveness of refusal reduction.

The isolated runnable Local Service also completed a Chinese chat request with Only on this Mac enabled, discovered Qwen3 when it was the only installed chat model, and returned the selected model's revision/hash in saved API snapshots. Qwen3 uses its embedded template with thinking disabled. The original Qwen2.5 model identity and files remain independently supported.

## Reproduce the gates

Additional lifecycle regression checks on 2026-11-22 cover model removal racing Generation admission, canceled inference/library leases, stopping before response headers, clearing during document parsing, late source responses after dialog closure, multi-file imports beyond four documents, stopping an import batch, and removal of cached library metadata. The corresponding implementation decision is [ADR-0050](adr/0050-serialize-local-model-and-document-lifecycle-changes.md).

Prepare assets and runtime, then run the opt-in tests with a temporary data directory. The first command downloads BGE; only after its success should the second gate download Qwen. Ordinary tests do not download model weights.

```sh
make build-service
export COVE_TEST_LOCAL_INFERENCE=1
export COVE_DATA_DIR="$(mktemp -d /private/tmp/cove-inference-acceptance.XXXXXX)"
export COVE_INFERENCE_RUNTIME="$PWD/.artifacts/inference/llama-server"
scripts/go -C services/local-service test ./internal/retrieval -run TestRealLocalRetrievalAcceptance -v -count=1
scripts/go -C services/local-service test ./internal/localmodels -run TestRealOfflineChatAcceptance -v -count=1
```

To exercise another model with the same offline-chat gate, set `COVE_TEST_CHAT_MODEL` to `qwen3-abliterated-chat`, `qwen25-1-5b-chat`, `qwen25-coder-1-5b-chat`, `gemma3-1b-chat`, `qwen35-2b-chat`, `lfm2-2-6b-chat`, `ministral3-3b-chat`, `qwen35-4b-chat`, `gemma3-4b-chat`, `phi4-mini-chat`, or `smollm3-3b-chat` for the second test command. The default remains Qwen2.5 0.5B. Each selected model is downloaded only when its verified weights are absent from the temporary data directory.

The fixtures and assertions live in the corresponding `acceptance_test.go` files and `internal/retrieval/testdata/chinese-retrieval.json`. Keep this data directory separate from everyday Cove data. No Provider credentials are needed for these tests.

## Recovery and result controls

Interrupted model transfers can resume on retry when the pinned source supports HTTP ranges. Complete files still pass size and SHA-256 checks before installation. Cancel discards partial files; failed downloads also offer Discard partial download. Speech bundles use the same recovery policy.

Document search offers a Minimum similarity filter. Zero includes all non-negative matches; higher values can return no results. This user-selected cutoff is not a confidence estimate or a calibrated answer-quality threshold. Results skip chunks whose original source sections are already represented.

Local chat reports waiting, model preparation, and generation activity. Switching inference models unloads the previous worker; switching back may require loading again. See [ADR 0058](adr/0058-improve-local-capability-feedback-and-recovery.md).

## Additional chat model acceptance

On 2026-11-26, the three Q4_K_M artifacts in [ADR 0069](adr/0069-add-qwen15b-and-gemma-local-chat.md) were downloaded from their pinned public sources, checked against their exact sizes and SHA-256 digests, and staged in a disposable data directory. Each passed the existing native offline-chat gate with llama.cpp b12606 and an unreachable external proxy:

| Model | Chinese smoke cases | Streamed text deltas | First text including load | Stop | Peak process resident memory |
| --- | --- | --- | --- | --- | --- |
| Qwen2.5 1.5B Instruct | 3/3 | 28 | 8,164 ms | 10 ms | 1,378,353,152 bytes |
| Qwen2.5 Coder 1.5B Instruct | 3/3 | 22 | 1,148 ms | 10 ms | 1,385,447,424 bytes |
| Gemma 3 1B IT | 3/3 | 30 | 1,107 ms | 7 ms | 996,786,176 bytes |

Each gate also completed a Chat-owned local-only Generation and verified the saved answer's selected artifact revision and hash. The files were staged before the gate, so its install call reused verified weights; the reported timings exclude downloads. These are limited synthetic extraction, rewrite, and explanation cases on one Apple Silicon development Mac, not representative Chinese, coding, or speed benchmarks. The different load times may include first-use runtime and operating-system cache effects. Model selection, file-size filtering, and unsent-draft preservation are additionally covered by workspace interaction tests.

### Text models around 2 GB

On 2026-12-24, the native offline-chat gate ran on an Apple Silicon Mac with llama.cpp b12606, verified weights staged in a temporary data directory and external HTTP proxies set to an unreachable address. Each model streamed an answer, stopped on request and saved a local-only Chat answer with the selected revision and digest.

| Model | Chinese smoke cases | Streamed text deltas | First text including load | Stop | Peak process resident memory |
| --- | --- | --- | --- | --- | --- |
| Qwen3.5 2B Q8_0 | 3/3 | 33 | 1,462 ms | 19 ms | 2,480,013,312 bytes |
| LFM2 2.6B Q6_K | 3/3 | 31 | 1,494 ms | 13 ms | 2,308,734,976 bytes |
| Ministral 3 3B Instruct Q4_K_M | 3/3 | 65 | 1,521 ms | 21 ms | 2,756,902,912 bytes |

These measurements cover one run per model and exclude downloads. The synthetic cases check extraction, rewriting and a brief explanation. Hardware and file caching affect the timings. The separate LFM2.5 2.6B Q5_K_M candidate returned no visible text twice on the reminder rewrite with the 256-token test budget, so the catalog uses LFM2 2.6B.

On the same date, four more text models passed the gate twice each on an M4 Pro with 24 GB of unified memory. The runs used the same llama.cpp build and proxy settings, with one SHA-256-verified model at a time in a temporary data directory. The first run for each model gave the following measurements, excluding downloads.

| Model | Chinese smoke cases | Streamed text deltas | First text including load | Stop | Peak process resident memory |
| --- | --- | --- | --- | --- | --- |
| Qwen3.5 4B Q3_K_M | 3/3 | 32 | 1,674 ms | 26 ms | 3,245,178,880 bytes |
| Gemma 3 4B IT Q3_K_M | 3/3 | 27 | 2,179 ms | 27 ms | 2,535,096,320 bytes |
| Phi-4 Mini Instruct Q3_K_M | 3/3 | 21 | 1,403 ms | 28 ms | 2,828,926,976 bytes |
| SmolLM3 3B Q4_K_M | 3/3 | 42 | 1,802 ms | 24 ms | 2,373,959,680 bytes |

The Chinese checks cover basic responses and can miss factual errors. For example, Phi-4 Mini implied that backups prevent drive failure. In separate one-off prompts, all four followed a room change across turns. Only Qwen3.5 returned the requested JSON without Markdown fences. All four missed the total for three $18 items with 15% off and $6 shipping when asked for a one-line answer. With a larger response budget and a request for intermediate amounts and a check, all four reached $51.90. Gemma corrected an earlier mistake in the same answer. These examples are too few to estimate accuracy.

## Pixel sprite acceptance

From the repository root, build the Apple Silicon worker and create a temporary directory for the model files.

```sh
make build-pixel-runtime
sprite_fixture_dir="$(mktemp -d /private/tmp/cove-pixel-assets.XXXXXX)"
```

Stage each file listed in [the pixel model catalog](../services/local-service/internal/localmodels/pixel_models.go) at `$sprite_fixture_dir/<model ID>/<bundle filename>`. Use the local bundle filename from the catalog when it differs from the upstream name. In the same shell, run the offline acceptance test.

```sh
cd services/local-service
COVE_SPEECH_RUNTIME="$PWD/../../.artifacts/speech" \
COVE_TEST_PIXEL_ASSETS="$sprite_fixture_dir" \
../../scripts/go test ./internal/localmodels -run '^TestPixelModelAcceptance$' -count=1
```

The test creates a disposable data directory and checks native dimensions, visible pixels and transparency for all three models. Pixel32 receives a Chinese prompt.

## Reviewed local tools

Use **Tools → Local tools** or a model card in **On this Mac**. Each result
can be reviewed and exported. Media results can become the next input.
Document search and project search also offer optional reranking when
Qwen3 Reranker is installed. No existing index needs a rebuild.

For a PDF, select a page and wait for its local preview before running the
tool. Cove renders just that page without invoking a model. To select an
object by keyboard, enter percentages from the left and top edges and
choose **Add point**.

![Review the twelve cells of a sample table before sharing them with Local Studio](images/local-studio-review.png)

On Apple Silicon, prepare the processing, pixel and inference runtimes.
Stage the exact [registered files](../services/local-service/internal/localmodels/tool_models.go)
as `$fixtures/<model ID>/<bundle filename>`. The ten downloads total
1,324,655,003 bytes. The optional PP-OCRv6 Small and Whisper Tiny bundles
use the [existing registry](../services/local-service/internal/localmodels/processing_models.go).
Add a short synthetic speech recording as `$fixtures/speech.wav` to test
transcription. Without a recording the test uses silence.

```sh
make build-inference-runtime build-speech-runtime build-pixel-runtime
COVE_DATA_DIR="$(mktemp -d)" \
COVE_SPEECH_RUNTIME="$PWD/.artifacts/speech" \
COVE_INFERENCE_RUNTIME="$PWD/.artifacts/inference/llama-server" \
COVE_TEST_TOOL_ASSETS="$fixtures" \
scripts/go -C services/local-service test ./internal/localmodels -count=1 -run '^TestRealLocalTools$'
```

The test feeds staged files through the installer, checks a synthetic
table, page transformations, point selection, depth dimensions, image
and text similarity, audio handoff and ranking, then removes the test
installations. These fixtures establish interoperability. Real document
accuracy, noisy speech quality and interactive latency vary with input
and hardware. [Local Studio](browser-app-examples/local-studio/) exercises
the reviewed SDK calls from an installed App.
