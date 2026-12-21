// Tensor preparation shared by the page and photo operations.
using ToolValues = std::vector<Ort::Value>;

template <typename T>
static Ort::Value tensorView(std::vector<T> &data, std::vector<int64_t> dims) {
  auto mem = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
  return Ort::Value::CreateTensor<T>(mem, data.data(), data.size(), dims.data(), dims.size());
}

static ToolValues runGraph(Ort::Env &env, const std::string &path, ToolValues &args, size_t count) {
  Ort::SessionOptions opts;
  opts.SetIntraOpNumThreads(4);
  Ort::Session session(env, path.c_str(), opts);
  Ort::AllocatorWithDefaultOptions allocator;
  require(session.GetInputCount() == args.size() && count <= session.GetOutputCount());
  std::vector<Ort::AllocatedStringPtr> names;
  std::vector<const char *> inputs, outputs;
  for (size_t i=0; i<args.size(); ++i) {
    names.push_back(session.GetInputNameAllocated(i, allocator));
    inputs.push_back(names.back().get());
  }
  for (size_t i=0; i<count; ++i) {
    names.push_back(session.GetOutputNameAllocated(i, allocator));
    outputs.push_back(names.back().get());
  }
  return session.Run(Ort::RunOptions{nullptr}, inputs.data(), args.data(), args.size(), outputs.data(), count);
}

static auto floats(Ort::Value &value, size_t size) {
  require(value.GetTensorTypeAndShapeInfo().GetElementCount() == size);
  const float *data = value.GetTensorData<float>();
  require(std::all_of(data, data+size, [](float v) {return std::isfinite(v);}));
  return data;
}

static void writeJSON(NSDictionary *data) {
  writeData([NSJSONSerialization dataWithJSONObject:data options:0 error:nullptr]);
}

// Undo ImageNet scaling before applying a model-specific transform.
static auto rgbTensor(const Image &image, int w, int h, float scale, float offset) {
  auto data = imageTensor(image, w, h, false);
  for (int c=0;c<3;++c) for (int i=0;i<w*h;++i) {
    auto &v = data[c*h*w+i];
    v = (v*deviation[c]+mean[c])*scale+offset;
  }
  return data;
}

static void cutout(Ort::Env &env, const std::string &root, Image &image, NSArray *points) {
  require(points.count >= 1 && points.count <= 16);
  auto pixels = imageTensor(image,1024,1024,false);
  ToolValues encoder;
  encoder.push_back(tensorView(pixels,{1,3,1024,1024}));
  auto features = runGraph(env,root+"/vision_encoder_int8.onnx",encoder,3);
  std::vector<float> coords,empty(1);
  std::vector<int64_t> labels;
  for (NSDictionary *point in points) {
    coords.push_back([point[@"x"] floatValue]*1024);
    coords.push_back([point[@"y"] floatValue]*1024);
    labels.push_back([point[@"exclude"] boolValue] ? 0 : 1);
  }
  int n = int(points.count);
  ToolValues decoder;
  decoder.push_back(tensorView(coords,{1,1,n,2}));
  decoder.push_back(tensorView(labels,{1,1,n}));
  decoder.push_back(tensorView(empty,{1,0,4}));
  for (auto &v : features) decoder.push_back(std::move(v));
  auto masks = runGraph(env,root+"/prompt_encoder_mask_decoder_int8.onnx",decoder,2);
  auto scores = floats(masks[0],3);
  auto best = std::max_element(scores,scores+3)-scores;
  auto map = floats(masks[1],3*256*256)+best*256*256;
  for (int y=0;y<image.height;y++) for (int x=0;x<image.width;x++) {
    float logit = sample(map,256,256,1,(x+.5)*256/image.width-.5,(y+.5)*256/image.height-.5);
    float a = std::clamp(logit+.5f,0.f,1.f);
    for(int c=0;c<4;++c) image.pixels[(y*image.width+x)*4+c]*=a;
  }
  writePNG(image);
}

static void depthMap(Ort::Env &env, const std::string &root, Image &image) {
  // Cap the long edge to bound attention memory on panoramic images.
  float scale = std::min(518.f / std::min(image.width,image.height), 770.f / std::max(image.width,image.height));
  int w = std::max(1,int(std::round(image.width*scale/14)))*14;
  int h = std::max(1,int(std::round(image.height*scale/14)))*14;
  auto pixels = imageTensor(image,w,h,false);
  Network graph(env,root+"/model_int8.onnx");
  auto result = graph.run(pixels,w,h);
  auto depth = floats(result,w*h);
  auto [low,high] = std::minmax_element(depth,depth+w*h);
  for(int y=0;y<image.height;++y) for(int x=0;x<image.width;++x) {
    float d = sample(depth,w,h,1,(x+.5)*w/image.width-.5,(y+.5)*h/image.height-.5);
    int k = (y*image.width+x)*4;
    uint8_t gray = uint8_t(std::clamp(255*(d-*low)/std::max(*high-*low,1e-7f),0.f,255.f));
    for(int c=0;c<3;++c) image.pixels[k+c] = gray;
    image.pixels[k+3]=255;
  }
  writePNG(image);
}

static void imageFeatures(Ort::Env &env, const std::string &root, const Image &image) {
  auto pixels = rgbTensor(image,224,224,2,-1);
  ToolValues args;
  args.push_back(tensorView(pixels,{1,3,224,224}));
  auto outputs = runGraph(env,root+"/vision_model_int8.onnx",args,2);
  auto data = floats(outputs[1],768);
  NSMutableArray *vector = [NSMutableArray array];
  for (int i=0;i<768;i++) [vector addObject:@(data[i])];
  writeJSON(@{@"vector":vector});
}

#include "document-tools.hpp"

static void runVisionTool(const std::string &task, const std::string &root, NSURL *url, NSDictionary *options) {
  Image image = [&]{
    if (![url.pathExtension isEqual:@"pdf"]) return loadImage(url);
    Owned<CGPDFDocumentRef, CGPDFDocumentRelease> doc(CGPDFDocumentCreateWithURL((__bridge CFURLRef)url));
    require(doc && CGPDFDocumentIsUnlocked(doc.get()));
    size_t count = CGPDFDocumentGetNumberOfPages(doc.get()), page = [options[@"page"] unsignedIntegerValue];
    require(count<=50 && page>=1 && page<=count);
    return renderPage(CGPDFDocumentGetPage(doc.get(),page));
  }();
  if (task=="local.previewPage") return writePNG(image);
  Ort::Env env(ORT_LOGGING_LEVEL_ERROR,"cove-tools");
  if (task=="local.cutout") return cutout(env,root,image,options[@"points"]);
  if (task=="local.depth") return depthMap(env,root,image);
  if (task=="local.embed") return imageFeatures(env,root,image);
  if (task=="local.unwarp") return unwarp(env,root,image);
  if (task=="local.orient") return orient(env,root,image);
  if (task=="local.layout" || task=="local.table") return documentRegions(env,root,image,task=="local.table",options);
  require(false);
}
