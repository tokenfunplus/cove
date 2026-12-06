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

## Pixel Party XL and model-specific approval

SDK 1.12 lets Apps request a specific catalog pixel model. A request for a
model different from the saved choice shows a new review. The service checks
the requested model and approval revision before returning a generated image.
Clearing the model also invalidates any open review, so a delayed save from
another window cannot restore the cleared approval.

Pixel Party XL uses the published SDXL UNet, both SDXL text encoders and an
FP16-safe SDXL VAE. Cove verifies the four pinned files and runs them with
the existing diffusion worker on Apple Silicon with macOS 15 or later.
The worker renders 1024 × 1024 and samples the nearest pixels at 128 × 128.
This extends remembered approval to the 128 × 128 output. The weights are
downloaded from their publishers. App packages contain neither weights nor
an inference runtime.
