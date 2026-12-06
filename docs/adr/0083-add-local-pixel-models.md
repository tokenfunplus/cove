# Add local pixel-art generation

Accepted on 2026-12-04.

Extend [ADR 0080](0080-add-local-image-generation-and-vision.md) with three independently installable image tools. The verified bundle includes the generator and its matching vocabulary, palette or text encoder. Each tool returns a transparent-capable RGBA PNG at its native resolution. M-P1 returns 16 x 16. UbaNova-32 and Pixel32 Bilingual return 32 x 32. Existing diffusion models return 512 x 512. Browser Apps receive the selected model's dimensions with the user-approved preview.

The one-shot Apple Silicon worker uses the bundled ONNX Runtime and Candle with Accelerate on macOS 13.3 and later. UbaNova reads tensor data from the pinned checkpoint and uses quantized CLIP token states. Pixel32 uses SigLIP 2 for free-form English and Chinese prompts. All three share the existing cancelable inference lease, integrity checks and bounded PNG validation. See the [catalog](../local-model-catalog.md) for artifact sizes and sources.

## Remembering a pixel model for an App copy

The trusted host can remember the local pixel model a user selects for a
particular installed copy. The first `images.generatePixel` request opens
Cove's selection dialog. Choosing **Generate and remember** authorizes the
selected model and saves the choice after a successful generation. Later
requests from the same copy use the saved model and return the native PNG
directly. This extends per-image approval from ADR 0080 only for an approved
16 × 16 or 32 × 32 model.

Each use rechecks the copy's image generation grant, settings revision and
approved model. Removing the grant, disabling or recovering the copy, restoring
its database or explicitly clearing the choice removes the saved approval.
