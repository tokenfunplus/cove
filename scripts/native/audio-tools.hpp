// Included by the processing worker. Keep all time offsets on the original 16 kHz timeline.
static std::vector<float> toolSamples(NSURL *url) {
  ExtAudioFileRef raw = nullptr;
  require(ExtAudioFileOpenURL((__bridge CFURLRef)url, &raw) == noErr);
  Owned<ExtAudioFileRef, ExtAudioFileDispose> file(raw);
  AudioStreamBasicDescription format{16000, kAudioFormatLinearPCM, kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked,
                                    4, 1, 4, 1, 32, 0};
  require(ExtAudioFileSetProperty(raw, kExtAudioFileProperty_ClientDataFormat, sizeof(format), &format) == noErr);
  std::vector<float> samples;
  constexpr UInt32 block = 16384;
  for (;;) {
    auto start = samples.size();
    samples.resize(start + block);
    UInt32 frames = block;
    AudioBufferList buffers{1, {{1, block * sizeof(float), samples.data() + start}}};
    require(ExtAudioFileRead(raw, &frames, &buffers) == noErr);
    samples.resize(start + frames);
    require(samples.size() <= 16000 * 300);
    if (!frames) break;
  }
  require(!samples.empty());
  return samples;
}

static void cleanAudio(std::vector<float> &samples, const std::string &root) {
  auto path = root + "/gtcrn_simple.onnx";
  SherpaOnnxOfflineSpeechDenoiserConfig config{};
  config.model.gtcrn.model = path.c_str();
  config.model.num_threads = 1;
  config.model.provider = "cpu";
  Owned<const SherpaOnnxOfflineSpeechDenoiser *, SherpaOnnxDestroyOfflineSpeechDenoiser> model(
      SherpaOnnxCreateOfflineSpeechDenoiser(&config));
  require(bool(model));
  uint32_t n = samples.size();
  // Pad the final FFT hop. A short final window otherwise loses samples.
  samples.resize((n + 255) / 256 * 256 + 512);
  Owned<const SherpaOnnxDenoisedAudio *, SherpaOnnxDestroyDenoisedAudio> output(
      SherpaOnnxOfflineSpeechDenoiserRun(model.get(), samples.data(), samples.size(), 16000));
  require(output && output->sample_rate == 16000 && output->n >= int(n));
  // Apple Silicon is little endian. Output a mono 16-bit PCM WAV.
  std::array<uint32_t,11> header{0x46464952, 36+n*2, 0x45564157, 0x20746d66, 16, 0x00010001,
                                 16000, 32000, 0x00100002, 0x61746164, n*2};
  require(std::fwrite(header.data(), 1, 44, stdout) == 44);
  std::vector<int16_t> pcm(n);
  for (size_t i=0; i<n; ++i) {
    float v = output->samples[i];
    require(std::isfinite(v));
    pcm[i] = int16_t(std::lround(std::clamp(v, -1.f, 1.f) * 32767));
  }
  require(std::fwrite(pcm.data(), 2, n, stdout) == n);
}

static void runAudioTool(const std::string &task, const std::string &root, NSURL *url, NSDictionary *options) {
  auto samples = toolSamples(url);
  if (task == "local.denoise") return cleanAudio(samples, root);
  auto path = root + "/silero_vad.onnx";
  SherpaOnnxVadModelConfig config{};
  config.silero_vad = {path.c_str(), .5f, .35f, .15f, 512, 20.f};
  config.sample_rate = 16000;
  config.num_threads = 1;
  config.provider = "cpu";
  Owned<const SherpaOnnxVoiceActivityDetector *, SherpaOnnxDestroyVoiceActivityDetector> vad(
      SherpaOnnxCreateVoiceActivityDetector(&config, 32.f));
  require(bool(vad));
  int length = int(samples.size());
  samples.resize((length+511)/512*512 + 8192);
  std::vector<std::pair<int,int>> spans;
  for (int i=0; i<int(samples.size()); i+=512) {
    SherpaOnnxVoiceActivityDetectorAcceptWaveform(vad.get(), samples.data()+i, 512);
    if (i+512 == int(samples.size())) SherpaOnnxVoiceActivityDetectorFlush(vad.get());
    while (!SherpaOnnxVoiceActivityDetectorEmpty(vad.get())) {
      Owned<const SherpaOnnxSpeechSegment *, SherpaOnnxDestroySpeechSegment> segment(
          SherpaOnnxVoiceActivityDetectorFront(vad.get()));
      require(bool(segment));
      int start = std::max(spans.empty() ? 0 : spans.back().second, segment->start);
      int end = std::min(length, segment->start + segment->n);
      while (start < end) {
        int next = std::min(end, start + 16000 * 25);
        spans.emplace_back(start, next);
        start = next;
      }
      SherpaOnnxVoiceActivityDetectorPop(vad.get());
    }
  }
  vad.reset();
  NSMutableArray *result = [NSMutableArray array];
  auto consume = [&](auto decode) {
    for (auto [start, end] : spans) {
      auto text = decode(samples.data()+start, end-start);
      NSString *line = [NSString stringWithUTF8String:text.c_str()];
      require(line != nil);
      [result addObject:@{@"start":@(start/16000.), @"end":@(end/16000.), @"text":line}];
    }
  };
  NSString *asr = options[@"asr"];
  NSArray<NSString *> *weights = options[@"weights"];
  if (!asr || spans.empty()) {
    consume([](const float *,int){return std::string();});
  } else if ([asr isEqual:@"whisper.cpp"]) {
    transcribeWhisperCpp(consume, weights[0].fileSystemRepresentation, "");
  } else {
    SherpaOnnxOfflineModelConfig model{};
    if ([asr isEqual:@"whisper"]) {
      model.whisper.encoder = weights[0].fileSystemRepresentation;
      model.whisper.decoder = weights[1].fileSystemRepresentation;
      model.whisper.language = "";
      model.whisper.task = "transcribe";
    } else {
      require([asr isEqual:@"sensevoice"]);
      model.sense_voice.model = weights[0].fileSystemRepresentation;
      model.sense_voice.language = "auto";
      model.sense_voice.use_itn = 1;
    }
    model.tokens = weights.lastObject.fileSystemRepresentation;
    transcribe(consume, model);
  }
  writeData([NSJSONSerialization dataWithJSONObject:@{@"segments":result} options:0 error:nullptr]);
}
