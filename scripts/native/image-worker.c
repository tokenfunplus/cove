#include <CoreGraphics/CoreGraphics.h>
#include <ImageIO/ImageIO.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include "stable-diffusion.h"

// The parent supplies one verified checkpoint and a UTF-8 prompt on stdin.
// Only the PNG is returned to the parent. Library diagnostics use stderr.
static bool write_png(FILE *out, const sd_image_t *image) {
    if (!image || !image->data || image->width != 512 || image->height != 512 || image->channel != 3) return false;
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

int main(int argc, char **argv) {
    if (argc != 3) return 1;
    enum sample_method_t sampler;
    if (!strcmp(argv[2], "sd-turbo")) sampler = EULER_A_SAMPLE_METHOD;
    else if (!strcmp(argv[2], "lcm-dreamshaper-v7")) sampler = LCM_SAMPLE_METHOD;
    else return 1;
    char prompt[4097] = {0};
    size_t size = fread(prompt, 1, sizeof(prompt), stdin);
    if (size == 0 || size == sizeof(prompt) || ferror(stdin) || memchr(prompt, 0, size)) return 1;
    FILE *out = fdopen(dup(STDOUT_FILENO), "wb");
    if (!out || dup2(STDERR_FILENO, STDOUT_FILENO) < 0) return 1;

    sd_ctx_params_t model;
    sd_ctx_params_init(&model);
    model.model_path = argv[1];
    model.vae_decode_only = true;
    model.free_params_immediately = true;
    sd_ctx_t *context = new_sd_ctx(&model);
    if (!context) return 1;
    sd_img_gen_params_t settings;
    sd_img_gen_params_init(&settings);
    settings.prompt = prompt;
    settings.width = 512;
    settings.height = 512;
    settings.batch_count = 1;
    settings.seed = arc4random();
    settings.sample_params.sample_steps = 4;
    settings.sample_params.guidance.txt_cfg = 1.0f;
    settings.sample_params.sample_method = sampler;
    settings.sample_params.scheduler = sd_get_default_scheduler(context, sampler);
    sd_image_t *result = generate_image(context, &settings);
    bool ok = write_png(out, result);
    if (result) free_sd_images(result, 1);
    free_sd_ctx(context);
    return fclose(out) == 0 && ok ? 0 : 1;
}
