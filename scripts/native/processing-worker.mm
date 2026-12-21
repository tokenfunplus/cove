#import <Foundation/Foundation.h>
#import <AudioToolbox/AudioToolbox.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>
#include "c-api.h"
#include "whisper.h"
#include "onnxruntime_cxx_api.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

template <typename Ref, auto Release>
struct Releaser {
  void operator()(Ref value) const { (void)Release(value); }
};

template <typename Ref, auto Release>
using Owned = std::unique_ptr<std::remove_pointer_t<Ref>, Releaser<Ref, Release>>;

static void require(bool condition) {
  if (!condition) throw std::runtime_error("Invalid local processing input or output");
}

struct Image {
  int width, height;
  std::vector<uint8_t> pixels;
  Image(int w, int h) : width(w), height(h), pixels(size_t(w) * h * 4) {}
};

static constexpr uint32_t rgbaLayout = uint32_t(kCGImageAlphaPremultipliedLast) | kCGBitmapByteOrder32Big;

static Image drawImage(int width, int height, auto draw) {
  Image result(width, height);
  Owned<CGColorSpaceRef, CGColorSpaceRelease> color(CGColorSpaceCreateWithName(kCGColorSpaceSRGB));
  Owned<CGContextRef, CGContextRelease> context(
      CGBitmapContextCreate(result.pixels.data(), width, height, 8, width * 4, color.get(),
                            rgbaLayout));
  require(bool(context));
  CGContextSetInterpolationQuality(context.get(), kCGInterpolationHigh);
  draw(context.get());
  return result;
}

static Image loadImage(NSURL *url) {
  NSDictionary *options = @{
    (__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
    (__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform: @YES,
    (__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize: @2048,
  };
  Owned<CGImageSourceRef, CFRelease> source(CGImageSourceCreateWithURL((__bridge CFURLRef)url, nullptr));
  require(bool(source) && CGImageSourceGetCount(source.get()) == 1);
  Owned<CGImageRef, CGImageRelease> image(
      CGImageSourceCreateThumbnailAtIndex(source.get(), 0, (__bridge CFDictionaryRef)options));
  require(bool(image));
  int width = int(CGImageGetWidth(image.get())), height = int(CGImageGetHeight(image.get()));
  require(width > 0 && height > 0 && width <= 2048 && height <= 2048);
  return drawImage(width, height, [&](CGContextRef context) {
    CGContextDrawImage(context, CGRectMake(0, 0, width, height), image.get());
  });
}

static Image renderPage(CGPDFPageRef page) {
  require(page != nullptr);
  CGRect bounds = CGPDFPageGetBoxRect(page, kCGPDFCropBox);
  double w = bounds.size.width, h = bounds.size.height;
  if (CGPDFPageGetRotationAngle(page) % 180 != 0) std::swap(w, h);
  require(std::isfinite(w) && std::isfinite(h) && w > 0 && h > 0);
  int width = std::max(1, int(2048 * (w / std::max(w, h))));
  int height = std::max(1, int(2048 * (h / std::max(w, h))));
  return drawImage(width, height, [&](CGContextRef context) {
    CGRect target = CGRectMake(0, 0, width, height);
    CGContextSetRGBFillColor(context, 1, 1, 1, 1);
    CGContextFillRect(context, target);
    CGContextConcatCTM(context, CGPDFPageGetDrawingTransform(page, kCGPDFCropBox, target, 0, true));
    CGContextDrawPDFPage(context, page);
  });
}

static float sample(const auto *pixels, int width, int height, int stride, double x, double y) {
  x = std::clamp(x, 0., width - 1.);
  y = std::clamp(y, 0., height - 1.);
  int x0 = int(x), y0 = int(y), x1 = std::min(x0 + 1, width - 1), y1 = std::min(y0 + 1, height - 1);
  float a = pixels[(y0 * width + x0) * stride], b = pixels[(y0 * width + x1) * stride];
  float c = pixels[(y1 * width + x0) * stride], d = pixels[(y1 * width + x1) * stride];
  return std::lerp(std::lerp(a, b, x - x0), std::lerp(c, d, x - x0), y - y0);
}

static constexpr std::array<float, 3> mean{.485f, .456f, .406f}, deviation{.229f, .224f, .225f};

static std::vector<float> imageTensor(const Image &image, int width, int height, bool bgr) {
  std::vector<float> tensor(size_t(width) * height * 3);
  for (int y = 0; y < height; ++y) {
    for (int x = 0; x < width; ++x) {
      double sourceX = (x + .5) * image.width / width - .5, sourceY = (y + .5) * image.height / height - .5;
      float alpha = sample(image.pixels.data() + 3, image.width, image.height, 4, sourceX, sourceY);
      for (int c = 0; c < 3; ++c) {
        float value = sample(image.pixels.data() + (bgr ? 2 - c : c), image.width, image.height, 4, sourceX, sourceY);
        tensor[(c * height + y) * width + x] = ((value + 255 - alpha) / 255 - mean[c]) / deviation[c];
      }
    }
  }
  return tensor;
}

class Network {
  Ort::Session session{nullptr};
  std::string input, output;
public:
  Network(Ort::Env &env, const std::string &path) {
    Ort::SessionOptions options;
    options.SetIntraOpNumThreads(4);
    options.SetInterOpNumThreads(1);
    session = Ort::Session(env, path.c_str(), options);
    Ort::AllocatorWithDefaultOptions allocator;
    require(session.GetInputCount() == 1 && session.GetOutputCount() >= 1);
    input = session.GetInputNameAllocated(0, allocator).get();
    output = session.GetOutputNameAllocated(0, allocator).get();
  }

  Ort::Value run(std::vector<float> &values, int width, int height) {
    std::array<int64_t, 4> shape{1, 3, height, width};
    auto info = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    auto tensor = Ort::Value::CreateTensor<float>(info, values.data(), values.size(), shape.data(), shape.size());
    const char *inputs[]{input.c_str()}, *outputs[]{output.c_str()};
    return std::move(session.Run(Ort::RunOptions{nullptr}, inputs, &tensor, 1, outputs, 1)[0]);
  }
};

static void writeData(NSData *data) {
  require(data != nil && std::fwrite(data.bytes, 1, data.length, stdout) == data.length);
}

static void writePNG(const Image &image) {
  Owned<CGDataProviderRef, CGDataProviderRelease> data(
      CGDataProviderCreateWithData(nullptr, image.pixels.data(), image.pixels.size(), nullptr));
  Owned<CGColorSpaceRef, CGColorSpaceRelease> color(CGColorSpaceCreateWithName(kCGColorSpaceSRGB));
  Owned<CGImageRef, CGImageRelease> result(
      CGImageCreate(image.width, image.height, 8, 32, image.width * 4, color.get(),
                    rgbaLayout, data.get(), nullptr, false, kCGRenderingIntentDefault));
  require(bool(result));
  NSMutableData *png = [NSMutableData data];
  Owned<CGImageDestinationRef, CFRelease> destination(
      CGImageDestinationCreateWithData((__bridge CFMutableDataRef)png, CFSTR("public.png"), 1, nullptr));
  require(bool(destination));
  CGImageDestinationAddImage(destination.get(), result.get(), nullptr);
  require(CGImageDestinationFinalize(destination.get()));
  writeData(png);
}

static void removeBackground(Ort::Env &env, const std::string &model, NSURL *url) {
  Image image = loadImage(url);
  Network network(env, model + "/model.onnx");
  auto tensor = imageTensor(image, 1024, 1024, false);
  auto output = network.run(tensor, 1024, 1024);
  auto shape = output.GetTensorTypeAndShapeInfo().GetShape();
  require(shape == std::vector<int64_t>({1, 1, 1024, 1024}));
  auto *mask = output.GetTensorMutableData<float>();
  for (int i = 0; i < 1024 * 1024; ++i) {
    mask[i] = 1.f / (1.f + std::exp(-mask[i]));
    require(std::isfinite(mask[i]));
  }
  for (int y = 0; y < image.height; ++y) {
    for (int x = 0; x < image.width; ++x) {
      float opacity = sample(mask, 1024, 1024, 1, (x + .5) * 1024 / image.width - .5, (y + .5) * 1024 / image.height - .5);
      for (int c = 0; c < 4; ++c) {
        auto &value = image.pixels[(y * image.width + x) * 4 + c];
        value = uint8_t(std::lround(value * opacity));
      }
    }
  }
  writePNG(image);
}

struct Box { int left, top, right, bottom; };

static std::vector<Box> textBoxes(const float *map, int width, int height) {
  std::vector<Box> boxes;
  std::vector<uint8_t> visited(size_t(width) * height);
  std::vector<int> queue;
  for (int i = 0; i < width * height; ++i) {
    if (visited[i] || !(map[i] >= .2f)) continue;
    Box box{i % width, i / width, i % width + 1, i / width + 1};
    queue.assign(1, i);
    visited[i] = 1;
    double score = 0;
    for (size_t next = 0; next < queue.size(); ++next) {
      int position = queue[next], x = position % width, y = position / width;
      box.left = std::min(box.left, x);
      box.right = std::max(box.right, x + 1);
      box.top = std::min(box.top, y);
      box.bottom = std::max(box.bottom, y + 1);
      score += map[position];
      for (auto [dx, dy] : { std::pair{-1, 0}, {1, 0}, {0, -1}, {0, 1} }) {
        int xx = x + dx, yy = y + dy, j = yy * width + xx;
        if (xx < 0 || xx >= width || yy < 0 || yy >= height || visited[j] || !(map[j] >= .2f)) continue;
        visited[j] = 1;
        queue.push_back(j);
      }
    }
    int w = box.right - box.left, h = box.bottom - box.top;
    if (w < 3 || h < 3 || queue.size() < 9 || score / queue.size() < .45) continue;
    int padding = std::max(2, int(.7 * w * h / (w + h)));
    boxes.push_back({std::max(0, box.left - padding), std::max(0, box.top - padding),
                     std::min(width, box.right + padding), std::min(height, box.bottom + padding)});
  }
  require(boxes.size() <= 512);
  std::sort(boxes.begin(), boxes.end(), [](const Box &a, const Box &b) {
    return std::pair(a.top / 10, a.left) < std::pair(b.top / 10, b.left);
  });
  return boxes;
}

static std::vector<float> recognitionTensor(const Image &image, Box box, int &width) {
  int w = box.right - box.left, h = box.bottom - box.top;
  bool vertical = h > 1.5 * w;
  constexpr int height = 48;
  int contentWidth = std::clamp(int(std::ceil(double(height) * (vertical ? h : w) / (vertical ? w : h))), 1, 3200);
  width = std::max(320, contentWidth);
  std::vector<float> tensor(size_t(width) * height * 3);
  for (int y = 0; y < height; ++y) {
    for (int x = 0; x < contentWidth; ++x) {
      double u = (x + .5) / contentWidth, v = (y + .5) / height;
      double sourceX = box.left + (vertical ? 1 - v : u) * w - .5, sourceY = box.top + (vertical ? u : v) * h - .5;
      float alpha = sample(image.pixels.data() + 3, image.width, image.height, 4, sourceX, sourceY);
      for (int c = 0; c < 3; ++c) {
        float value = sample(image.pixels.data() + 2 - c, image.width, image.height, 4, sourceX, sourceY);
        tensor[(c * height + y) * width + x] = (value + 255 - alpha) / 127.5f - 1;
      }
    }
  }
  return tensor;
}

static NSString *readText(Network &detector, Network &recognizer, NSArray<NSString *> *dictionary, const Image &image, NSMutableArray *positions = nil) {
  double ratio = std::min(1., 1920. / std::max(image.width, image.height));
  int width = std::max(32, int(std::round(image.width * ratio / 32)) * 32);
  int height = std::max(32, int(std::round(image.height * ratio / 32)) * 32);
  auto input = imageTensor(image, width, height, true);
  auto output = detector.run(input, width, height);
  auto shape = output.GetTensorTypeAndShapeInfo().GetShape();
  require(shape == std::vector<int64_t>({1, 1, height, width}));
  auto boxes = textBoxes(output.GetTensorData<float>(), width, height);
  NSMutableArray<NSString *> *lines = [NSMutableArray array];
  for (auto box : boxes) {
    box = {box.left * image.width / width, box.top * image.height / height,
           std::min(image.width, (box.right * image.width + width - 1) / width),
           std::min(image.height, (box.bottom * image.height + height - 1) / height)};
    int lineWidth = 0;
    auto line = recognitionTensor(image, box, lineWidth);
    auto prediction = recognizer.run(line, lineWidth, 48);
    auto dimensions = prediction.GetTensorTypeAndShapeInfo().GetShape();
    require(dimensions.size() == 3 && dimensions[0] == 1 && dimensions[1] > 0 &&
            dimensions[2] == static_cast<int64_t>(dictionary.count + 1));
    auto *scores = prediction.GetTensorData<float>();
    size_t classes = size_t(dimensions[2]), previous = 0;
    NSMutableString *text = [NSMutableString string];
    for (int64_t t = 0; t < dimensions[1]; ++t) {
      const float *row = scores + t * classes;
      size_t index = std::max_element(row, row + classes) - row;
      if (index != 0 && index != previous) [text appendString:dictionary[index - 1]];
      previous = index;
    }
    if (text.length > 0) {
      [lines addObject:text];
      if (positions) [positions addObject:@{@"text": text, @"box": @[@(double(box.left)/image.width), @(double(box.top)/image.height),
        @(double(box.right)/image.width), @(double(box.bottom)/image.height)]}];
    }
  }
  return [lines componentsJoinedByString:@"\n"];
}

static void ocr(Ort::Env &env, const std::string &model, NSURL *url, NSURL *dictionaryURL, bool pdf) {
  NSData *data = [NSData dataWithContentsOfURL:dictionaryURL];
  require(data != nil);
  NSArray<NSString *> *dictionary = [NSJSONSerialization JSONObjectWithData:data options:0 error:nullptr];
  require(dictionary.count > 1);
  Network detector(env, model + "/detector.onnx"), recognizer(env, model + "/recognizer.onnx");
  NSMutableArray<NSString *> *pages = [NSMutableArray array];
  if (pdf) {
    Owned<CGPDFDocumentRef, CGPDFDocumentRelease> document(
        CGPDFDocumentCreateWithURL((__bridge CFURLRef)url));
    require(bool(document) && CGPDFDocumentIsUnlocked(document.get()));
    size_t count = CGPDFDocumentGetNumberOfPages(document.get());
    require(count >= 1 && count <= 50);
    for (size_t index = 1; index <= count; ++index) {
      @autoreleasepool {
        [pages addObject:readText(detector, recognizer, dictionary, renderPage(CGPDFDocumentGetPage(document.get(), index)))];
      }
    }
  } else {
    [pages addObject:readText(detector, recognizer, dictionary, loadImage(url))];
  }
  writeData([NSJSONSerialization dataWithJSONObject:pages options:0 error:nullptr]);
}

static void transcribeBlocks(NSURL *url, auto decode) {
  ExtAudioFileRef file = nullptr;
  require(ExtAudioFileOpenURL((__bridge CFURLRef)url, &file) == noErr);
  Owned<ExtAudioFileRef, ExtAudioFileDispose> audio(file);
  AudioStreamBasicDescription format{16000, kAudioFormatLinearPCM, kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked,
                                    4, 1, 4, 1, 32, 0};
  require(ExtAudioFileSetProperty(file, kExtAudioFileProperty_ClientDataFormat, sizeof(format), &format) == noErr);
  constexpr UInt32 maxSamples = 16000 * 300, block = 16000 * 25;
  std::vector<float> samples(block);
  std::string transcript;
  for (UInt32 total = 0;;) {
    UInt32 frames = block;
    AudioBufferList buffers{1, {{1, block * sizeof(float), samples.data()}}};
    require(ExtAudioFileRead(file, &frames, &buffers) == noErr);
    if (frames == 0) break;
    total += frames;
    require(total <= maxSamples);
    if (frames < 1600 || std::none_of(samples.begin(), samples.begin() + frames, [](float v) { return std::abs(v) > .003f; })) continue;
    auto text = decode(samples.data(), frames);
    if (!text.empty()) {
      if (!transcript.empty()) transcript += '\n';
      transcript += text;
    }
  }
  require(std::fwrite(transcript.data(), 1, transcript.size(), stdout) == transcript.size());
}

static void transcribe(auto consume, const SherpaOnnxOfflineModelConfig &modelConfig) {
  SherpaOnnxOfflineRecognizerConfig config{};
  config.feat_config.sample_rate = 16000;
  config.feat_config.feature_dim = 80;
  config.model_config = modelConfig;
  config.model_config.provider = "cpu";
  config.model_config.num_threads = 4;
  config.decoding_method = "greedy_search";
  Owned<const SherpaOnnxOfflineRecognizer *, SherpaOnnxDestroyOfflineRecognizer> recognizer(
      SherpaOnnxCreateOfflineRecognizer(&config));
  require(bool(recognizer));
  consume( [&](const float *samples, int frames) {
    Owned<const SherpaOnnxOfflineStream *, SherpaOnnxDestroyOfflineStream> stream(
        SherpaOnnxCreateOfflineStream(recognizer.get()));
    require(bool(stream));
    SherpaOnnxAcceptWaveformOffline(stream.get(), 16000, samples, frames);
    SherpaOnnxDecodeOfflineStream(recognizer.get(), stream.get());
    Owned<const SherpaOnnxOfflineRecognizerResult *, SherpaOnnxDestroyOfflineRecognizerResult> result(
        SherpaOnnxGetOfflineStreamResult(stream.get()));
    require(bool(result) && result->text != nullptr);
    return std::string(result->text);
  });
}

static void transcribeWhisperCpp(auto consume, const char *model, const char *language) {
  auto options = whisper_context_default_params();
  options.use_gpu = false;
  Owned<whisper_context *, whisper_free> context(whisper_init_from_file_with_params(model, options));
  require(bool(context));
  auto params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
  params.language = *language ? language : "auto";
  params.n_threads = 4;
  params.no_context = true;
  params.print_realtime = params.print_progress = params.print_timestamps = false;
  consume( [&](const float *samples, int frames) {
    require(whisper_full(context.get(), params, samples, frames) == 0);
    std::string text;
    for (int i = 0; i < whisper_full_n_segments(context.get()); ++i) {
      text += whisper_full_get_segment_text(context.get(), i);
    }
    return text;
  });
}

#include "audio-tools.hpp"
#include "vision-tools.hpp"

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    try {
      require(argc >= 4);
      std::string task = argv[1], model = argv[2];
      NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[3]]];
      auto blocks = [&](auto decode) { transcribeBlocks(url, decode); };
      if (task.starts_with("local.") && argc == 5) {
        NSData *data = [NSData dataWithContentsOfFile:[NSString stringWithUTF8String:argv[4]]];
        require(data != nil);
        NSDictionary *config = [NSJSONSerialization JSONObjectWithData:data options:0 error:nullptr];
        require(config != nil);
        if (task == "local.denoise" || task == "local.segments") runAudioTool(task, model, url, config);
        else runVisionTool(task, model, url, config);
      } else if (task == "whisper.cpp" && argc == 6) {
        transcribeWhisperCpp(blocks, argv[5], argv[4]);
      } else if (task == "whisper" || task == "sensevoice") {
        SherpaOnnxOfflineModelConfig asr{};
        if (task == "whisper") {
          require(argc == 8);
          asr.whisper.encoder = argv[5];
          asr.whisper.decoder = argv[6];
          asr.whisper.language = argv[4];
          asr.whisper.task = "transcribe";
          asr.tokens = argv[7];
        } else {
          require(argc == 7);
          asr.sense_voice.model = argv[5];
          asr.sense_voice.language = *argv[4] ? argv[4] : "auto";
          asr.sense_voice.use_itn = 1;
          asr.tokens = argv[6];
        }
        transcribe(blocks, asr);
      } else {
        Ort::Env env(ORT_LOGGING_LEVEL_ERROR, "cove-processing");
        if (task == "ocr" && argc == 6) {
          ocr(env, model, url, [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[4]]], std::string(argv[5]) == "pdf");
        } else if (task == "background_removal" && argc == 4) {
          removeBackground(env, model, url);
        } else {
          require(false);
        }
      }
      return 0;
    } catch (const std::exception &) {
      return 1;
    }
  }
}
