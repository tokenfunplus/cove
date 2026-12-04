# Add local pixel-art generation

Accepted on 2026-12-04.

Extend [ADR 0080](0080-add-local-image-generation-and-vision.md) with three independently installable image tools. The verified bundle includes the generator and its matching vocabulary, palette or text encoder. Each tool returns a transparent-capable RGBA PNG at its native resolution. M-P1 returns 16 x 16. UbaNova-32 and Pixel32 Bilingual return 32 x 32. Existing diffusion models return 512 x 512. Browser Apps receive the selected model's dimensions with the user-approved preview.

The one-shot Apple Silicon worker uses the bundled ONNX Runtime and Candle with Accelerate on macOS 13.3 and later. UbaNova reads tensor data from the pinned checkpoint and uses quantized CLIP token states. Pixel32 uses SigLIP 2 for free-form English and Chinese prompts. All three share the existing cancelable inference lease, integrity checks and bounded PNG validation. See the [catalog](../local-model-catalog.md) for artifact sizes and sources.
