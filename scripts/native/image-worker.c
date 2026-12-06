#include <CoreGraphics/CoreGraphics.h>
#include <ImageIO/ImageIO.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include "stable-diffusion.h"

// The parent supplies verified model files and a UTF-8 prompt on stdin.
// Only the PNG is returned to the parent. Library diagnostics use stderr.
static bool write_png(FILE *out, const sd_image_t *image, size_t rendered_size, bool pixel_art) {
    if (!image || !image->data || image->width != rendered_size || image->height != rendered_size || image->channel != 3) return false;
    uint8_t pixels[128 * 128 * 3];
    sd_image_t thumbnail = {128, 128, 3, pixels};
    if (pixel_art) {
        const size_t scale = rendered_size / thumbnail.width;
        for (size_t y = 0; y < thumbnail.height; y++) {
            for (size_t x = 0; x < thumbnail.width; x++) {
                const size_t source = ((y * scale + scale / 2) * image->width + x * scale + scale / 2) * 3;
                memcpy(pixels + (y * thumbnail.width + x) * 3, image->data + source, 3);
            }
        }
        image = &thumbnail;
    }
    size_t row = image->width * 3;
    CGDataProviderRef provider = CGDataProviderCreateWithData(NULL, image->data, row * image->height, NULL);
    CGColorSpaceRef colors = CGColorSpaceCreateDeviceRGB();
    CGImageRef bitmap = provider && colors ? CGImageCreate(image->width, image->height, 8, 24, row, colors, kCGImageAlphaNone,
                                      provider, NULL, false, kCGRenderingIntentDefault) : NULL;
    CFMutableDataRef buffer = CFDataCreateMutable(NULL, 0);
    CGImageDestinationRef dest = buffer ? CGImageDestinationCreateWithData(buffer, CFSTR("public.png"), 1, NULL) : NULL;
    bool ok = false;
    if (bitmap && dest) {
        CGImageDestinationAddImage(dest, bitmap, NULL);
        if (CGImageDestinationFinalize(dest)) {
            size_t size = (size_t)CFDataGetLength(buffer);
            ok = size <= 2 * 1024 * 1024 && fwrite(CFDataGetBytePtr(buffer), 1, size, out) == size;
        }
    }
    if (dest) CFRelease(dest);
    if (buffer) CFRelease(buffer);
    if (bitmap) CGImageRelease(bitmap);
    if (colors) CGColorSpaceRelease(colors);
    if (provider) CGDataProviderRelease(provider);
    return ok;
}

static bool asset_path(char path[PATH_MAX], const char *directory, const char *name) {
    int length = snprintf(path, PATH_MAX, "%s/%s", directory, name);
    return length > 0 && length < PATH_MAX;
}

int main(int argc, char **argv) {
    if (argc != 3) return 1;
    bool pixel_art = !strcmp(argv[2], "pixel-party-xl");
    enum sample_method_t sampler;
    if (!strcmp(argv[2], "sd-turbo")) sampler = EULER_A_SAMPLE_METHOD;
    else if (!strcmp(argv[2], "lcm-dreamshaper-v7")) sampler = LCM_SAMPLE_METHOD;
    else if (pixel_art) sampler = EULER_SAMPLE_METHOD;
    else return 1;
    char prompt[4097] = {0};
    size_t size = fread(prompt, 1, sizeof(prompt), stdin);
    if (size == 0 || size == sizeof(prompt) || ferror(stdin) || memchr(prompt, 0, size)) return 1;
    FILE *out = fdopen(dup(STDOUT_FILENO), "wb");
    if (!out || dup2(STDERR_FILENO, STDOUT_FILENO) < 0) return 1;

    char vae[PATH_MAX], clip_g[PATH_MAX];
    sd_ctx_params_t model;
    sd_ctx_params_init(&model);
    model.model_path = argv[1];
    if (pixel_art) {
        // The directory supplies the Diffusers UNet names. Pass CLIP-G
        // explicitly so the runtime preserves the second SDXL encoder.
        if (!asset_path(vae, argv[1], "vae/diffusion_pytorch_model.safetensors") ||
            !asset_path(clip_g, argv[1], "text_encoder_2/model.safetensors")) return 1;
        model.vae_path = vae;
        model.clip_g_path = clip_g;
        model.flash_attn = true;
    }
    model.vae_decode_only = true;
    model.free_params_immediately = true;
    sd_ctx_t *context = new_sd_ctx(&model);
    if (!context) return 1;
    sd_img_gen_params_t settings;
    sd_img_gen_params_init(&settings);
    char styled_prompt[sizeof(prompt) + 32];
    if (pixel_art) snprintf(styled_prompt, sizeof(styled_prompt), "%s. in pixel art style", prompt);
    settings.prompt = pixel_art ? styled_prompt : prompt;
    if (pixel_art) settings.negative_prompt = "mixels, amateur, multiple, text";
    const int rendered_size = pixel_art ? 1024 : 512;
    settings.width = rendered_size;
    settings.height = rendered_size;
    settings.batch_count = 1;
    settings.seed = arc4random();
    settings.sample_params.sample_steps = pixel_art ? 25 : 4;
    settings.sample_params.guidance.txt_cfg = pixel_art ? 6.0f : 1.0f;
    settings.sample_params.sample_method = sampler;
    settings.sample_params.scheduler = sd_get_default_scheduler(context, sampler);
    sd_image_t *result = generate_image(context, &settings);
    bool ok = write_png(out, result, rendered_size, pixel_art);
    if (result) free_sd_images(result, 1);
    free_sd_ctx(context);
    return fclose(out) == 0 && ok ? 0 : 1;
}
