import type { LocalModel } from "./local-model-types";

// The catalog describes the reviewed release. The optional installer checks
// for the latest compatible revision only on an explicit install or update.
export const coveIntentModel: LocalModel = {
  id: "cove-intent",
  name: "Cove Intent",
  publisher: "Cove",
  purpose: "classify",
  role: "Tool",
  availability: "ready",
  benefit: "Suggest actions as you type",
  example: "A lightbulb in chat suggests tools, installed apps and saved memories.",
  limitation: "Matching runs on this Mac. Downloads use GitHub and Hugging Face.",
  languages: ["en", "zh"],
  languageLabel: "English and Chinese",
  weightMB: 0.156387,
  format: "JSON",
  runtime: "Cove Local Service",
  license: "MIT",
  licenseUrl: "https://github.com/tokenfunplus/cove-intent/blob/3a9694dec50b65417454d48d1a2bb57b207d4797/LICENSE",
  files: ["model.json"],
  setup: "Install to enable local draft suggestions. Manage updates and removal under Installed.",
  modelUrl: "https://huggingface.co/TokenFunPlus/cove-intent",
  filesUrl: "https://huggingface.co/TokenFunPlus/cove-intent/tree/1b9a2e2f9e09641c995104b58390a9cf1e053b4b",
  source: "Publisher",
  revision: "1b9a2e2f9e09641c995104b58390a9cf1e053b4b",
};

// Curated discovery metadata. Only entries marked ready have Cove installers.
export const curatedLocalModels = [
  coveIntentModel,
  {
    "id": "mini-pixel-art-m-p1",
    "name": "mini-pixel-art M-P1",
    "publisher": "AnticPan",
    "purpose": "image_generation",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Generate a small item or creature",
    "example": "A red potion bottle or a green slime.",
    "limitation": "Uses a fixed English vocabulary and a 16 by 16 canvas.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 17.9,
    "format": "ONNX FP32",
    "runtime": "Cove pixel worker on Apple Silicon",
    "license": "MIT",
    "licenseUrl": "https://huggingface.co/AnticPan/mini-pixel-art",
    "files": [
      "m-p1/model.onnx",
      "vocab.json",
      "palette.bin"
    ],
    "setup": "Install the verified bundle, then choose Generate an image. Requires Apple Silicon and macOS 13.3 or later.",
    "modelUrl": "https://huggingface.co/AnticPan/mini-pixel-art",
    "filesUrl": "https://huggingface.co/AnticPan/mini-pixel-art/tree/bd954d7888f863e37a6af8846bb523bf6aec214f",
    "source": "Publisher",
    "revision": "bd954d7888f863e37a6af8846bb523bf6aec214f"
  },
  {
    "id": "ubanova-32",
    "name": "UbaNova-32",
    "publisher": "Muhammad Fahril Irkham",
    "purpose": "image_generation",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Draw a building or character sprite",
    "example": "A wooden house with a red roof.",
    "limitation": "One 32 by 32 sprite. Spatial relationships and some colors may vary.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 152.0,
    "format": "FP16 decoder and INT8 CLIP",
    "runtime": "Cove pixel worker on Apple Silicon",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/ubanova/UbaNova-32",
    "files": [
      "model32_v11.pt",
      "palette.npy",
      "onnx/text_model_int8.onnx",
      "tokenizer.json"
    ],
    "setup": "Install the verified bundle, then choose Generate an image. Requires Apple Silicon and macOS 13.3 or later.",
    "modelUrl": "https://huggingface.co/ubanova/UbaNova-32",
    "filesUrl": "https://huggingface.co/ubanova/UbaNova-32/tree/71bb467922753a80f30306d45de370b01c7fa23c",
    "source": "Publisher",
    "revision": "71bb467922753a80f30306d45de370b01c7fa23c"
  },
  {
    "id": "pixel32-bilingual",
    "name": "Pixel32 Bilingual v3 Reflow",
    "publisher": "dlwj",
    "purpose": "image_generation",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Draw a sprite from English or Chinese",
    "example": "Describe a small character, item, or building.",
    "limitation": "One 32 by 32 sprite with a limited palette.",
    "languages": [
      "en",
      "zh"
    ],
    "languageLabel": "English and Chinese",
    "weightMB": 227.6,
    "format": "INT8 ONNX and SigLIP 2",
    "runtime": "Cove pixel worker on Apple Silicon",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/dlwj/pixel32-bilingual",
    "files": [
      "v3_reflow/pixflow32_student_int8.onnx",
      "onnx/siglip2_enzh/text_model_enzh_int8.onnx",
      "onnx/siglip2_enzh/vocab_remap.bin",
      "tokenizer.json"
    ],
    "setup": "Install the verified bundle, then choose Generate an image. Requires Apple Silicon and macOS 13.3 or later.",
    "modelUrl": "https://huggingface.co/dlwj/pixel32-bilingual",
    "filesUrl": "https://huggingface.co/dlwj/pixel32-bilingual/tree/c6ea60e8664ca28dd7deeda366a69d10f0e6296a",
    "source": "Publisher",
    "revision": "c6ea60e8664ca28dd7deeda366a69d10f0e6296a"
  },
  {
    "id": "smolvlm2-500m",
    "name": "SmolVLM2 500M",
    "publisher": "Hugging Face",
    "purpose": "vision",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Describe an image offline",
    "example": "Attach a PNG and ask which objects are visible.",
    "limitation": "Small print, counts, and fine details can be misread.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 545.6,
    "format": "GGUF \u00b7 Q8_0",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/HuggingFaceTB/SmolVLM2-500M-Video-Instruct",
    "files": [
      "SmolVLM2-500M-Video-Instruct-Q8_0.gguf",
      "mmproj-SmolVLM2-500M-Video-Instruct-Q8_0.gguf"
    ],
    "setup": "Cove installs the matching model and vision projector together. Choose Use in this chat, attach a PNG, and enter your question.",
    "modelUrl": "https://huggingface.co/HuggingFaceTB/SmolVLM2-500M-Video-Instruct",
    "filesUrl": "https://huggingface.co/ggml-org/SmolVLM2-500M-Video-Instruct-GGUF/tree/ccd7aae53bcb1997355c2f094959e72b3642ce17",
    "source": "Community conversion",
    "revision": "ccd7aae53bcb1997355c2f094959e72b3642ce17"
  },
  {
    "id": "internvl3-1b",
    "name": "InternVL3 1B",
    "publisher": "OpenGVLab",
    "purpose": "vision",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Ask about an image in Chinese or English",
    "example": "Attach a screenshot and ask about a label or a visible object.",
    "limitation": "Small print, counts, and fine details can be misread.",
    "languages": [
      "zh",
      "en",
      "multilingual"
    ],
    "languageLabel": "Chinese and English",
    "weightMB": 1007.8,
    "format": "GGUF \u00b7 Q8_0",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/OpenGVLab/InternVL3-1B",
    "files": [
      "InternVL3-1B-Instruct-Q8_0.gguf",
      "mmproj-InternVL3-1B-Instruct-Q8_0.gguf"
    ],
    "setup": "Cove installs the matching model and vision projector together. Choose Use in this chat, attach a PNG, and enter your question.",
    "modelUrl": "https://huggingface.co/OpenGVLab/InternVL3-1B",
    "filesUrl": "https://huggingface.co/ggml-org/InternVL3-1B-Instruct-GGUF/tree/c622c04f3b46dc8ef733ca64ffb25a800c4041cc",
    "source": "Community conversion",
    "revision": "c622c04f3b46dc8ef733ca64ffb25a800c4041cc"
  },
  {
    "id": "sd-turbo",
    "name": "SD-Turbo",
    "publisher": "Stability AI",
    "purpose": "image_generation",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Generate a picture from a description",
    "example": "Describe a subject, setting, and lighting in English.",
    "limitation": "Generates one 512 \u00d7 512 PNG. Fine lettering and faces may be inaccurate.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 1847.9,
    "format": "GGUF \u00b7 Q4_0",
    "runtime": "stable-diffusion.cpp \u00b7 macOS 15+",
    "license": "Stability AI Community License",
    "licenseUrl": "https://huggingface.co/samoudi/sd-turbo-gguf/blob/0b5ee51e9a43b33b2d32865781719a85a2248c12/LICENSE.md",
    "files": [
      "sd_turbo_q4_0.gguf"
    ],
    "setup": "Powered by Stability AI. Download the model, then choose Generate an image. Inference runs locally on Apple Silicon with macOS 15 or later.",
    "modelUrl": "https://huggingface.co/stabilityai/sd-turbo",
    "filesUrl": "https://huggingface.co/samoudi/sd-turbo-gguf/tree/0b5ee51e9a43b33b2d32865781719a85a2248c12",
    "source": "Community conversion",
    "revision": "0b5ee51e9a43b33b2d32865781719a85a2248c12"
  },
  {
    "id": "lcm-dreamshaper-v7",
    "name": "LCM DreamShaper v7",
    "publisher": "Latent Consistency Models / Lykon",
    "purpose": "image_generation",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Create an illustration from a prompt",
    "example": "Describe a watercolor landscape or a character portrait in English.",
    "limitation": "Generates one 512 \u00d7 512 PNG. Exact composition and lettering can vary.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 2134.7,
    "format": "GGUF \u00b7 F16",
    "runtime": "stable-diffusion.cpp \u00b7 macOS 15+",
    "license": "MIT (LCM model card), CreativeML Open RAIL-M (base)",
    "licenseUrl": "https://huggingface.co/SimianLuo/LCM_Dreamshaper_v7",
    "files": [
      "LCM_Dreamshaper_v7-f16.gguf"
    ],
    "setup": "Download the checkpoint and choose Generate an image. Four LCM sampling steps run locally on Apple Silicon with macOS 15 or later.",
    "modelUrl": "https://huggingface.co/SimianLuo/LCM_Dreamshaper_v7",
    "filesUrl": "https://huggingface.co/Steward/lcm-dreamshaper-v7-gguf/tree/ae3fa73e105d5f848a4ef122e2ce14c92123bf1a",
    "source": "Community conversion",
    "revision": "ae3fa73e105d5f848a4ef122e2ce14c92123bf1a"
  },
  {
    "id": "whisper-small-int8",
    "name": "Whisper Small INT8",
    "publisher": "OpenAI / sherpa-onnx",
    "purpose": "voice",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Transcribe speech on this Mac",
    "example": "Convert a recording into editable text for chat.",
    "limitation": "Works best with clear audio. Recordings can be up to five minutes.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual",
    "weightMB": 375.5,
    "format": "ONNX \u00b7 INT8",
    "runtime": "sherpa-onnx",
    "license": "MIT",
    "licenseUrl": "https://github.com/openai/whisper",
    "files": [
      "small-encoder.int8.onnx",
      "small-decoder.int8.onnx",
      "small-tokens.txt"
    ],
    "setup": "Open Transcribe audio in Chat tools or use this model here.",
    "modelUrl": "https://huggingface.co/openai/whisper-small",
    "filesUrl": "https://huggingface.co/csukuangfj/sherpa-onnx-whisper-small/tree/8f3c18b358db4d1f2fc1eae49d75cd20989e4309",
    "source": "Community conversion",
    "revision": "8f3c18b358db4d1f2fc1eae49d75cd20989e4309"
  },
  {
    "id": "whisper-medium-q5-0",
    "name": "Whisper Medium Q5_0",
    "publisher": "OpenAI / whisper.cpp",
    "purpose": "voice",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Transcribe multilingual audio with Whisper Medium",
    "example": "Convert a recording into editable text for chat.",
    "limitation": "Works best with clear audio. Recordings can be up to five minutes.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual",
    "weightMB": 539.2,
    "format": "GGML \u00b7 Q5_0",
    "runtime": "whisper.cpp",
    "license": "MIT",
    "licenseUrl": "https://github.com/openai/whisper",
    "files": [
      "ggml-medium-q5_0.bin"
    ],
    "setup": "Open Transcribe audio in Chat tools or use this model here.",
    "modelUrl": "https://huggingface.co/openai/whisper-medium",
    "filesUrl": "https://huggingface.co/ggerganov/whisper.cpp/tree/5359861c739e955e79d9a303bcbc70fb988958b1",
    "source": "Community conversion",
    "revision": "5359861c739e955e79d9a303bcbc70fb988958b1"
  },
  {
    "id": "pp-ocrv6-small",
    "name": "PP-OCRv6 Small",
    "publisher": "PaddlePaddle",
    "purpose": "ocr",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Extract text from an image or PDF",
    "example": "Read screenshots or index a scanned PDF in the local library.",
    "limitation": "Review reading order and characters on complex layouts.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual",
    "weightMB": 31.2,
    "format": "ONNX \u00b7 detector and recognizer",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx",
    "files": [
      "detector.onnx",
      "recognizer.onnx",
      "recognizer.yml"
    ],
    "setup": "Use Extract text or select Run OCR on imported PDFs in the local library.",
    "modelUrl": "https://paddlepaddle.github.io/PaddleX/latest/en/pipeline_usage/tutorials/ocr_pipelines/OCR.html",
    "filesUrl": "https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/tree/b8f84f0b80c529de40b4fbb3544b84fa7233a513",
    "source": "Publisher",
    "revision": "b8f84f0b80c529de40b4fbb3544b84fa7233a513"
  },
  {
    "id": "qwen3-embedding-06b",
    "name": "Qwen3 Embedding 0.6B",
    "publisher": "Qwen",
    "purpose": "search",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Find documents across languages",
    "example": "Search a Japanese or English document using a Chinese query.",
    "limitation": "Index the selected documents with this model before searching.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual",
    "weightMB": 639.2,
    "format": "GGUF \u00b7 Q8_0",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF",
    "files": [
      "Qwen3-Embedding-0.6B-Q8_0.gguf"
    ],
    "setup": "Choose it in document search and index the documents you want to use.",
    "modelUrl": "https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF",
    "filesUrl": "https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/tree/370f27d7550e0def9b39c1f16d3fbaa13aa67728",
    "source": "Publisher",
    "revision": "370f27d7550e0def9b39c1f16d3fbaa13aa67728"
  },
  {
    "id": "birefnet-lite",
    "name": "BiRefNet Lite",
    "publisher": "Zheng Peng / ONNX Community",
    "purpose": "background_removal",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Export a subject with a transparent background",
    "example": "Remove the background of a photo or a generated image.",
    "limitation": "Complex edges can need review. Output fits within 2,048 pixels per side.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 224,
    "format": "ONNX \u00b7 FP32",
    "runtime": "ONNX Runtime",
    "license": "MIT",
    "licenseUrl": "https://huggingface.co/ZhengPeng7/BiRefNet_lite",
    "files": [
      "onnx/model.onnx"
    ],
    "setup": "Open Remove background in Chat tools or use this model here.",
    "modelUrl": "https://huggingface.co/ZhengPeng7/BiRefNet_lite",
    "filesUrl": "https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/tree/de15b22ba131738a16dff04aab8bdf8dc32e3ac1",
    "source": "Community conversion",
    "revision": "de15b22ba131738a16dff04aab8bdf8dc32e3ac1"
  },
  {
    "id": "bge-small-zh",
    "name": "BGE Small Chinese v1.5",
    "publisher": "BAAI",
    "purpose": "search",
    "role": "Tool",
    "benefit": "Find Chinese documents by meaning",
    "example": "Find a passage even when your question uses different words.",
    "limitation": "Produces search vectors; a separate model writes the answer.",
    "languages": [
      "zh"
    ],
    "languageLabel": "Chinese",
    "weightMB": 26.5,
    "format": "GGUF \u00b7 Q8_0",
    "runtime": "llama.cpp",
    "license": "MIT",
    "files": [
      "bge-small-zh-v1.5-q8_0.gguf"
    ],
    "setup": "This GGUF includes tokenizer metadata. Cove installs a pinned, SHA-256-checked conversion from Compendium Labs and runs it locally.",
    "modelUrl": "https://huggingface.co/BAAI/bge-small-zh-v1.5",
    "filesUrl": "https://huggingface.co/CompendiumLabs/bge-small-zh-v1.5-gguf/tree/5bf683e6a1bd454bbb60ba051088c50731d63fcb",
    "source": "Community conversion",
    "availability": "ready",
    "licenseUrl": "https://huggingface.co/BAAI/bge-small-zh-v1.5",
    "revision": "5bf683e6a1bd454bbb60ba051088c50731d63fcb"
  },
  {
    "id": "qwen-small-chat",
    "name": "Qwen2.5 0.5B Instruct",
    "publisher": "Qwen",
    "purpose": "write",
    "role": "Chat model",
    "benefit": "Try lightweight offline writing and chat",
    "example": "Experiment with short rewrites and extracting text from supplied material.",
    "limitation": "Experimental: can invent facts and produce incorrect code. Verify all outputs.",
    "languages": [
      "en",
      "zh"
    ],
    "languageLabel": "Chinese and English",
    "weightMB": 491.4,
    "format": "GGUF \u00b7 Q4_K_M",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "files": [
      "qwen2.5-0.5b-instruct-q4_k_m.gguf"
    ],
    "setup": "Cove installs this pinned GGUF with its tokenizer metadata and bundled runtime. Experimental rewriting and extraction only; review outputs.",
    "modelUrl": "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF",
    "filesUrl": "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/tree/9217f5db79a29953eb74d5343926648285ec7e67",
    "source": "Publisher",
    "availability": "ready",
    "licenseUrl": "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF",
    "revision": "9217f5db79a29953eb74d5343926648285ec7e67"
  },
  {
    "id": "qwen3-abliterated-chat",
    "name": "Qwen3 0.6B Abliterated Q5_K_M",
    "publisher": "mlabonne / Qwen",
    "purpose": "write",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Try offline chat with reduced refusals",
    "example": "Compare an experimental abliterated Qwen3 with the original Qwen2.5 model.",
    "limitation": "Experimental: reduced refusals do not improve accuracy. Facts and code may be wrong. Verify all outputs.",
    "languages": [
      "en",
      "zh"
    ],
    "languageLabel": "Chinese and English",
    "weightMB": 444.4,
    "format": "GGUF \u00b7 Q5_K_M",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/mlabonne/Qwen3-0.6B-abliterated-GGUF",
    "files": [
      "qwen3-0.6b-abliterated.q5_k_m.gguf"
    ],
    "setup": "Cove installs a pinned, SHA-256-checked GGUF and runs its bundled chat template in non-thinking mode. Context is limited to 4,096 tokens and output to 1,024 tokens.",
    "modelUrl": "https://huggingface.co/mlabonne/Qwen3-0.6B-abliterated",
    "filesUrl": "https://huggingface.co/mlabonne/Qwen3-0.6B-abliterated-GGUF/tree/92351f431cfdd36f71149aaf072a6490a68e144e",
    "source": "Publisher",
    "revision": "92351f431cfdd36f71149aaf072a6490a68e144e"
  },
  {
    "id": "qwen35-2b-chat",
    "name": "Qwen3.5 2B",
    "publisher": "Qwen / Unsloth conversion",
    "purpose": "write",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Summarize and rewrite multilingual notes",
    "example": "Condense a Chinese meeting transcript into three English bullet points.",
    "limitation": "Text only in Cove, with thinking disabled. Check names and figures against the original.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual, including Chinese and Japanese",
    "weightMB": 2012.0,
    "format": "GGUF \u00b7 Q8_0",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/Qwen/Qwen3.5-2B",
    "files": [
      "Qwen3.5-2B-Q8_0.gguf"
    ],
    "setup": "Cove verifies the GGUF with SHA-256 and runs its embedded chat template. The context limit is 4,096 tokens, with up to 1,024 output tokens.",
    "modelUrl": "https://huggingface.co/Qwen/Qwen3.5-2B",
    "filesUrl": "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/tree/f6d5376be1edb4d416d56da11e5397a961aca8ae",
    "source": "Community conversion",
    "revision": "f6d5376be1edb4d416d56da11e5397a961aca8ae"
  },
  {
    "id": "lfm2-2-6b-chat",
    "name": "LFM2 2.6B",
    "publisher": "Liquid AI",
    "purpose": "write",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Extract structured details from text",
    "example": "Turn a project update into a table of owners, tasks, and due dates.",
    "limitation": "Check extracted fields against the source. The LFM license applies.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual, including Chinese and Japanese",
    "weightMB": 2110.8,
    "format": "GGUF \u00b7 Q6_K",
    "runtime": "llama.cpp",
    "license": "LFM Open License 1.0",
    "licenseUrl": "https://huggingface.co/LiquidAI/LFM2-2.6B-GGUF/blob/a759abdc5955d4ca97763e5cb7ff3940589ba898/LICENSE",
    "files": [
      "LFM2-2.6B-Q6_K.gguf"
    ],
    "setup": "Cove verifies the GGUF with SHA-256 and runs its embedded chat template. The context limit is 4,096 tokens, with up to 1,024 output tokens.",
    "modelUrl": "https://huggingface.co/LiquidAI/LFM2-2.6B",
    "filesUrl": "https://huggingface.co/LiquidAI/LFM2-2.6B-GGUF/tree/a759abdc5955d4ca97763e5cb7ff3940589ba898",
    "source": "Publisher",
    "revision": "a759abdc5955d4ca97763e5cb7ff3940589ba898"
  },
  {
    "id": "ministral3-3b-chat",
    "name": "Ministral 3 3B Instruct",
    "publisher": "Mistral AI / Unsloth conversion",
    "purpose": "write",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Draft replies from short instructions",
    "example": "Turn rough notes into a polite email in English, Chinese, or Japanese.",
    "limitation": "Text only in Cove. Check that the draft preserves your facts and tone.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual, including Chinese and Japanese",
    "weightMB": 2146.5,
    "format": "GGUF \u00b7 Q4_K_M",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/mistralai/Ministral-3-3B-Instruct-2512",
    "files": [
      "Ministral-3-3B-Instruct-2512-Q4_K_M.gguf"
    ],
    "setup": "Cove verifies the GGUF with SHA-256 and runs its embedded chat template. The context limit is 4,096 tokens, with up to 1,024 output tokens.",
    "modelUrl": "https://huggingface.co/mistralai/Ministral-3-3B-Instruct-2512",
    "filesUrl": "https://huggingface.co/unsloth/Ministral-3-3B-Instruct-2512-GGUF/tree/7564922f37fa5bbb62b87f09a55c12f1f91d7a6a",
    "source": "Community conversion",
    "revision": "7564922f37fa5bbb62b87f09a55c12f1f91d7a6a"
  },
  {
    "id": "qwen35-4b-chat",
    "name": "Qwen3.5 4B",
    "publisher": "Qwen / Unsloth conversion",
    "purpose": "write",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Compare multilingual drafts offline",
    "example": "Compare two Chinese project updates and list the changes in English.",
    "limitation": "Text only, with thinking disabled. This 3-bit conversion can lose detail. Verify the summary.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual, including Chinese and Japanese",
    "weightMB": 2293.4,
    "format": "GGUF \u00b7 Q3_K_M",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/Qwen/Qwen3.5-4B",
    "files": [
      "Qwen3.5-4B-Q3_K_M.gguf"
    ],
    "setup": "Cove verifies the GGUF with SHA-256 and runs its embedded chat template. The context limit is 4,096 tokens, with up to 1,024 output tokens.",
    "modelUrl": "https://huggingface.co/Qwen/Qwen3.5-4B",
    "filesUrl": "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/tree/e87f176479d0855a907a41277aca2f8ee7a09523",
    "source": "Community conversion",
    "revision": "e87f176479d0855a907a41277aca2f8ee7a09523"
  },
  {
    "id": "gemma3-4b-chat",
    "name": "Gemma 3 4B IT",
    "publisher": "Google / Unsloth conversion",
    "purpose": "write",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Edit short articles for a new audience",
    "example": "Rewrite a technical paragraph as a short explanation for a first-time reader.",
    "limitation": "Text only in Cove. Check the wording and facts. The Gemma terms apply.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual, including Chinese and Japanese",
    "weightMB": 2098.5,
    "format": "GGUF \u00b7 Q3_K_M",
    "runtime": "llama.cpp",
    "license": "Gemma",
    "licenseUrl": "https://ai.google.dev/gemma/terms",
    "files": [
      "gemma-3-4b-it-Q3_K_M.gguf"
    ],
    "setup": "Cove verifies the GGUF with SHA-256 and runs its embedded chat template. The context limit is 4,096 tokens, with up to 1,024 output tokens.",
    "modelUrl": "https://huggingface.co/google/gemma-3-4b-it",
    "filesUrl": "https://huggingface.co/unsloth/gemma-3-4b-it-GGUF/tree/5a3566e716d80f709ed7b79817eaf7733d2a1fce",
    "source": "Community conversion",
    "revision": "5a3566e716d80f709ed7b79817eaf7733d2a1fce"
  },
  {
    "id": "phi4-mini-chat",
    "name": "Phi-4 Mini Instruct",
    "publisher": "Microsoft / Unsloth conversion",
    "purpose": "write",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Work through math and logic questions",
    "example": "Calculate a discount or explain a short code example step by step.",
    "limitation": "Small numerical errors can change the result. Check calculations and test generated code.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual, including Chinese and Japanese",
    "weightMB": 2117.5,
    "format": "GGUF \u00b7 Q3_K_M",
    "runtime": "llama.cpp",
    "license": "MIT",
    "licenseUrl": "https://huggingface.co/microsoft/Phi-4-mini-instruct",
    "files": [
      "Phi-4-mini-instruct-Q3_K_M.gguf"
    ],
    "setup": "Cove verifies the GGUF with SHA-256 and runs its embedded chat template. The context limit is 4,096 tokens, with up to 1,024 output tokens.",
    "modelUrl": "https://huggingface.co/microsoft/Phi-4-mini-instruct",
    "filesUrl": "https://huggingface.co/unsloth/Phi-4-mini-instruct-GGUF/tree/78eb92a46fc37e6b524df991ed9aca9bc6aa7b80",
    "source": "Community conversion",
    "revision": "78eb92a46fc37e6b524df991ed9aca9bc6aa7b80"
  },
  {
    "id": "smollm3-3b-chat",
    "name": "SmolLM3 3B",
    "publisher": "Hugging Face / Unsloth conversion",
    "purpose": "write",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Rewrite English and European language drafts",
    "example": "Turn rough notes into a concise English email or a French summary.",
    "limitation": "Thinking is disabled. For Chinese or Japanese, choose another model.",
    "languages": [
      "en",
      "multilingual"
    ],
    "languageLabel": "English, French, Spanish, German, Italian, and Portuguese",
    "weightMB": 1915.3,
    "format": "GGUF \u00b7 Q4_K_M",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/HuggingFaceTB/SmolLM3-3B",
    "files": [
      "SmolLM3-3B-Q4_K_M.gguf"
    ],
    "setup": "Cove verifies the GGUF with SHA-256 and runs its embedded chat template. The context limit is 4,096 tokens, with up to 1,024 output tokens.",
    "modelUrl": "https://huggingface.co/HuggingFaceTB/SmolLM3-3B",
    "filesUrl": "https://huggingface.co/unsloth/SmolLM3-3B-GGUF/tree/a7bc17204c8a326d6bd6e466e076959eddae2025",
    "source": "Community conversion",
    "revision": "a7bc17204c8a326d6bd6e466e076959eddae2025"
  },
  {
    "id": "qwen25-1-5b-chat",
    "name": "Qwen2.5 1.5B Instruct",
    "publisher": "Qwen",
    "purpose": "write",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Write and summarize offline with a larger Qwen",
    "example": "Try Chinese and English summaries, rewrites, and extraction from supplied text.",
    "limitation": "Experimental: facts and code may be wrong. Review summaries and extracted information.",
    "languages": [
      "en",
      "zh",
      "multilingual"
    ],
    "languageLabel": "Multilingual, including Chinese",
    "weightMB": 1117.3,
    "format": "GGUF \u00b7 Q4_K_M",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF",
    "files": [
      "qwen2.5-1.5b-instruct-q4_k_m.gguf"
    ],
    "setup": "Cove installs a pinned, SHA-256-checked publisher GGUF and runs its embedded chat template. Context is limited to 4,096 tokens and output to 1,024 tokens.",
    "modelUrl": "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF",
    "filesUrl": "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/tree/91cad51170dc346986eccefdc2dd33a9da36ead9",
    "source": "Publisher",
    "revision": "91cad51170dc346986eccefdc2dd33a9da36ead9"
  },
  {
    "id": "qwen25-coder-1-5b-chat",
    "name": "Qwen2.5 Coder 1.5B Instruct",
    "publisher": "Qwen",
    "purpose": "code",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Write and explain short code locally",
    "example": "Draft a small function or explain a supplied code snippet, then run independent tests.",
    "limitation": "Experimental coding model. Generated code can be incorrect; review and test it independently.",
    "languages": [
      "en",
      "zh",
      "multilingual"
    ],
    "languageLabel": "Multilingual, including Chinese",
    "weightMB": 1117.3,
    "format": "GGUF \u00b7 Q4_K_M",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF",
    "files": [
      "qwen2.5-coder-1.5b-instruct-q4_k_m.gguf"
    ],
    "setup": "Cove installs a pinned, SHA-256-checked publisher GGUF and runs its embedded chat template. Context is limited to 4,096 tokens and output to 1,024 tokens.",
    "modelUrl": "https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF",
    "filesUrl": "https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/tree/f86cb2c1fa58255f8052cc32aeede1b7482d4361",
    "source": "Publisher",
    "revision": "f86cb2c1fa58255f8052cc32aeede1b7482d4361"
  },
  {
    "id": "gemma3-1b-chat",
    "name": "Gemma 3 1B IT",
    "publisher": "Google / bartowski conversion",
    "purpose": "write",
    "role": "Chat model",
    "availability": "ready",
    "benefit": "Try a compact text-only writing model",
    "example": "Compare short summaries and rewrites with a different local model family.",
    "limitation": "Experimental text-only model. Facts and code may be wrong. Uses the Gemma model license.",
    "languages": [
      "en",
      "zh",
      "multilingual"
    ],
    "languageLabel": "Multilingual, including Chinese",
    "weightMB": 806.1,
    "format": "GGUF \u00b7 Q4_K_M",
    "runtime": "llama.cpp",
    "license": "Gemma",
    "licenseUrl": "https://huggingface.co/google/gemma-3-1b-it",
    "files": [
      "google_gemma-3-1b-it-Q4_K_M.gguf"
    ],
    "setup": "Cove installs a pinned, SHA-256-checked community conversion and runs its embedded chat template. Context is limited to 4,096 tokens and output to 1,024 tokens. This 1B model accepts text only.",
    "modelUrl": "https://huggingface.co/google/gemma-3-1b-it",
    "filesUrl": "https://huggingface.co/bartowski/google_gemma-3-1b-it-GGUF/tree/116f76234503685a98f572982177b11d44ec8ff1",
    "source": "Community conversion",
    "revision": "116f76234503685a98f572982177b11d44ec8ff1"
  },
  {
    "id": "rapidocr",
    "name": "PP-OCRv4 Mobile",
    "publisher": "PaddleOCR \u00b7 RapidOCR conversion",
    "purpose": "ocr",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Read Chinese text in screenshots",
    "example": "Extract printed Chinese and English text from images before searching it.",
    "limitation": "Detection and recognition are both needed. Layout, tables, handwriting, and small text need review.",
    "languages": [
      "en",
      "zh"
    ],
    "languageLabel": "Chinese and English",
    "weightMB": 15.6,
    "format": "ONNX \u00b7 detector + recognizer",
    "runtime": "RapidOCR / ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://rapidai.github.io/RapidOCRDocs/main/en/model_licenses/",
    "files": [
      "PP-OCRv4/ch_PP-OCRv4_det_infer.onnx",
      "PP-OCRv4/ch_PP-OCRv4_rec_infer.onnx"
    ],
    "setup": "Size includes both mobile networks. Also needs the recognition dictionary and image preprocessing; orientation classification is optional.",
    "modelUrl": "https://github.com/PaddlePaddle/PaddleOCR",
    "filesUrl": "https://huggingface.co/SWHL/RapidOCR/tree/1cfba2e90fc938db55889873735088de210cc173",
    "source": "Community conversion",
    "revision": "1cfba2e90fc938db55889873735088de210cc173"
  },
  {
    "id": "opus-en-zh",
    "name": "OPUS-MT EN-ZH",
    "publisher": "Helsinki-NLP",
    "purpose": "translate",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Translate English into Chinese",
    "example": "Translate a short English passage locally before working with its Chinese text.",
    "limitation": "Direction-specific translation. Names, terminology, and formatting can be mistranslated.",
    "languages": [
      "en",
      "zh"
    ],
    "languageLabel": "English \u2192 Chinese",
    "weightMB": 113.1,
    "format": "ONNX \u00b7 INT8 encoder + decoder",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/Helsinki-NLP/opus-mt-en-zh",
    "files": [
      "onnx/encoder_model_quantized.onnx",
      "onnx/decoder_model_merged_quantized.onnx"
    ],
    "setup": "Requires both networks, matching SentencePiece/tokenizer files, and autoregressive decoding. The reverse direction uses a separate model.",
    "modelUrl": "https://huggingface.co/Helsinki-NLP/opus-mt-en-zh",
    "filesUrl": "https://huggingface.co/Xenova/opus-mt-en-zh/tree/046f55aec303cdee3e0318604406d4df20f1e8ea",
    "source": "Community conversion",
    "revision": "046f55aec303cdee3e0318604406d4df20f1e8ea"
  },
  {
    "id": "supertonic-3-ja",
    "name": "Supertonic 3 \u00b7 Japanese",
    "publisher": "Supertone",
    "purpose": "speak",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Read Japanese aloud on this Mac",
    "example": "Listen to a Japanese story or review a pronunciation with one of ten voices.",
    "limitation": "Names and uncommon kanji may have multiple readings. Use kana to specify a reading.",
    "languages": [
      "ja"
    ],
    "languageLabel": "Japanese",
    "weightMB": 398.9,
    "format": "ONNX \u00b7 full precision",
    "runtime": "Bundled sherpa-onnx 2.0.3 \u00b7 Apple Silicon",
    "license": "Open RAIL-M",
    "licenseUrl": "https://huggingface.co/Supertone/supertonic-3/blob/3cadd1ee6394adea1bd021217a0e650ede09a323/LICENSE",
    "files": [
      "duration_predictor.onnx",
      "text_encoder.onnx",
      "vector_estimator.onnx",
      "vocoder.onnx",
      "tts.json",
      "LICENSE",
      "unicode_indexer.bin",
      "voice.bin"
    ],
    "setup": "Install the full-precision networks and preset voices, then open On this Mac > Speech to preview Japanese text. Requires macOS 13.3 or later on Apple Silicon.",
    "modelUrl": "https://huggingface.co/Supertone/supertonic-3",
    "filesUrl": "https://huggingface.co/Supertone/supertonic-3/tree/3cadd1ee6394adea1bd021217a0e650ede09a323",
    "source": "Publisher",
    "revision": "3cadd1ee6394adea1bd021217a0e650ede09a323"
  },
  {
    "id": "kokoro-zh",
    "name": "Kokoro 82M v1.1 \u00b7 Chinese",
    "publisher": "hexgrad \u00b7 sherpa-onnx conversion",
    "purpose": "speak",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Read Chinese text aloud",
    "example": "Listen to Mandarin passages and mixed Chinese-English answers.",
    "limitation": "Names, numbers, and mixed-language pronunciation need review.",
    "languages": [
      "zh",
      "en"
    ],
    "languageLabel": "Chinese and English",
    "weightMB": 147.1,
    "format": "ONNX \u00b7 INT8",
    "runtime": "Bundled local speech runtime \u00b7 Apple Silicon",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh",
    "files": [
      "model.int8.onnx",
      "tokens.txt",
      "voices.bin",
      "lexicon-zh.txt",
      "lexicon-us-en.txt",
      "date-zh.fst",
      "number-zh.fst",
      "phone-zh.fst"
    ],
    "setup": "Cove downloads and verifies the complete model, voice, and language files. Choose a voice in On this Mac > Speech. Requires macOS 13.3 or later on Apple Silicon.",
    "modelUrl": "https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh",
    "filesUrl": "https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models",
    "source": "Community conversion",
    "revision": "259c9c8bc906d6078e4e0570421885dabb68b539c2f970fcbb890a58eeaf3e9c"
  },
  {
    "id": "sensevoice",
    "name": "SenseVoice Small",
    "publisher": "FunAudioLLM \u00b7 sherpa-onnx conversion",
    "purpose": "voice",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Transcribe Chinese and multilingual recordings",
    "example": "Turn Mandarin, Cantonese, English, Japanese, or Korean speech into text.",
    "limitation": "Supports five spoken languages. Review names and numbers in the transcript.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Chinese, Cantonese, English, Japanese, Korean",
    "weightMB": 239.5,
    "format": "ONNX \u00b7 INT8",
    "runtime": "sherpa-onnx",
    "license": "FunASR Model License",
    "licenseUrl": "https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE",
    "files": [
      "model.int8.onnx",
      "tokens.txt"
    ],
    "setup": "Open Transcribe audio in Chat tools or use this model here.",
    "modelUrl": "https://huggingface.co/FunAudioLLM/SenseVoiceSmall",
    "filesUrl": "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/tree/2365baeacb507f821a0c8120fcee3d484dba7a07",
    "source": "Community conversion",
    "revision": "2365baeacb507f821a0c8120fcee3d484dba7a07"
  },
  {
    "id": "mobilenet-vision",
    "name": "MobileNetV4 Conv Small",
    "publisher": "Google \u00b7 timm / ONNX Community",
    "purpose": "vision",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Classify everyday pictures",
    "example": "Assign a picture to one of the predefined ImageNet categories.",
    "limitation": "Classifies an entire image; it cannot describe arbitrary scenes or read text.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 3.9,
    "format": "ONNX \u00b7 INT8",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/timm/mobilenetv4_conv_small.e2400_r224_in1k",
    "files": [
      "onnx/model_quantized.onnx"
    ],
    "setup": "Requires the matching 224-pixel image processor, normalization, and class labels.",
    "modelUrl": "https://huggingface.co/timm/mobilenetv4_conv_small.e2400_r224_in1k",
    "filesUrl": "https://huggingface.co/onnx-community/mobilenetv4_conv_small.e2400_r224_in1k/tree/3ba07f12712fa58fd6b3d661f9909c9e332c5005",
    "source": "Community conversion",
    "revision": "3ba07f12712fa58fd6b3d661f9909c9e332c5005"
  },
  {
    "id": "qwen-coder",
    "name": "Qwen2.5 Coder 0.5B Instruct",
    "publisher": "Qwen",
    "purpose": "code",
    "role": "Chat model",
    "availability": "explore",
    "benefit": "Experiment with a dedicated small coding model",
    "example": "Try short code completions and explanations in a code-focused model.",
    "limitation": "May produce invalid code or incorrect explanations. Run independent checks; it cannot execute code.",
    "languages": [
      "en"
    ],
    "languageLabel": "English \u00b7 code",
    "weightMB": 491.4,
    "format": "GGUF \u00b7 Q4_K_M",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF",
    "files": [
      "qwen2.5-coder-0.5b-instruct-q4_k_m.gguf"
    ],
    "setup": "Requires a compatible chat template and separate runtime integration. It is not a tool runner or replacement for testing.",
    "modelUrl": "https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF",
    "filesUrl": "https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF/tree/ebb2015119c907b064c512bf053e945850b5875f",
    "source": "Publisher",
    "revision": "ebb2015119c907b064c512bf053e945850b5875f"
  },
  {
    "id": "fasttext-language",
    "name": "fastText Language ID 176",
    "publisher": "Meta / fastText",
    "purpose": "classify",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Identify the language of a text",
    "example": "Route a document to an appropriate language-specific tool.",
    "limitation": "Short, mixed-language, or unusual text can be misidentified. Detects language and does not translate.",
    "languages": [
      "en",
      "zh",
      "multilingual"
    ],
    "languageLabel": "Multilingual \u00b7 176 languages",
    "weightMB": 0.917,
    "format": "fastText \u00b7 compressed FTZ",
    "runtime": "fastText",
    "license": "CC-BY-SA-3.0",
    "licenseUrl": "https://fasttext.cc/docs/en/language-identification.html",
    "files": [
      "lid.176.ftz"
    ],
    "setup": "Requires UTF-8 input and a fastText runtime. This compact classifier does not use ONNX or generate text.",
    "modelUrl": "https://github.com/facebookresearch/fastText",
    "filesUrl": "https://fasttext.cc/docs/en/language-identification.html",
    "source": "Publisher"
  },
  {
    "id": "nomic-embed",
    "name": "Nomic Embed Text v1.5",
    "publisher": "Nomic AI",
    "purpose": "search",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Retrieve passages from English documents",
    "example": "Explore another embedding family for local notes and document search.",
    "limitation": "Dimensions, pooling, and prefixes differ from BGE. Existing BGE indexes cannot be reused.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 84.1,
    "format": "GGUF \u00b7 Q4_K_M",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF",
    "files": [
      "nomic-embed-text-v1.5.Q4_K_M.gguf"
    ],
    "setup": "Requires search_query: and search_document: prefixes and correct pooling. Long-context settings need separate verification.",
    "modelUrl": "https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF",
    "filesUrl": "https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF/tree/0188c9bf409793f810680a5a431e7b899c46104c",
    "source": "Publisher",
    "revision": "0188c9bf409793f810680a5a431e7b899c46104c"
  },
  {
    "id": "multilingual-rerank",
    "name": "mMARCO Multilingual MiniLM v2",
    "publisher": "Sentence Transformers",
    "purpose": "rerank",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Rerank Chinese and multilingual search results",
    "example": "Score question and passage pairs after an initial search.",
    "limitation": "Reranks a shortlist; it does not search a library or generate answers by itself.",
    "languages": [
      "en",
      "zh",
      "multilingual"
    ],
    "languageLabel": "Multilingual \u00b7 including Chinese",
    "weightMB": 118.6,
    "format": "ONNX \u00b7 INT8 ARM64",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/cross-encoder/mmarco-mMiniLMv2-L12-H384-v1",
    "files": [
      "onnx/model_qint8_arm64.onnx"
    ],
    "setup": "Requires the matching tokenizer and paired query/passage encoding. Compare scores within one query.",
    "modelUrl": "https://huggingface.co/cross-encoder/mmarco-mMiniLMv2-L12-H384-v1",
    "filesUrl": "https://huggingface.co/cross-encoder/mmarco-mMiniLMv2-L12-H384-v1/tree/1427fd652930e4ba29e8149678df786c240d8825",
    "source": "Publisher",
    "revision": "1427fd652930e4ba29e8149678df786c240d8825"
  },
  {
    "id": "deepfilter-audio",
    "name": "DeepFilterNet3",
    "publisher": "DeepFilterNet",
    "purpose": "audio",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Reduce background noise in speech",
    "example": "Clean a noisy recording before transcription or listening.",
    "limitation": "Speech enhancement can alter the recording. This is not transcription, music separation, or speaker identification.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 8.0,
    "format": "ONNX \u00b7 compressed model bundle",
    "runtime": "DeepFilterNet",
    "license": "MIT OR Apache-2.0",
    "licenseUrl": "https://github.com/Rikorose/DeepFilterNet#license",
    "files": [
      "DeepFilterNet3_onnx.tar.gz"
    ],
    "setup": "The 7,983,136-byte archive contains the networks and configuration. Requires DeepFilterNet preprocessing and 48 kHz audio; expanded files need more disk space.",
    "modelUrl": "https://github.com/Rikorose/DeepFilterNet",
    "filesUrl": "https://github.com/Rikorose/DeepFilterNet/blob/main/models/DeepFilterNet3_onnx.tar.gz",
    "source": "Publisher"
  },
  {
    "id": "smollm-chat",
    "name": "SmolLM2 360M Instruct",
    "publisher": "Hugging Face",
    "purpose": "write",
    "role": "Chat model",
    "availability": "explore",
    "benefit": "Explore small English writing tasks",
    "example": "Try constrained rewriting and simple extraction in English.",
    "limitation": "English-focused and limited in size. It is not a reliable factual or coding assistant.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 386.4,
    "format": "GGUF \u00b7 Q8_0",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct",
    "files": [
      "smollm2-360m-instruct-q8_0.gguf"
    ],
    "setup": "Requires its chat template and tokenizer metadata. This publisher export is Q8_0; working memory exceeds the weight size.",
    "modelUrl": "https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct",
    "filesUrl": "https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct-GGUF/tree/593b5a2e04c8f3e4ee880263f93e0bd2901ad47f",
    "source": "Publisher",
    "revision": "593b5a2e04c8f3e4ee880263f93e0bd2901ad47f"
  },
  {
    "id": "lfm-small-chat",
    "name": "LFM2.5 350M",
    "publisher": "Liquid AI",
    "purpose": "write",
    "role": "Chat model",
    "availability": "explore",
    "benefit": "Try a compact multilingual chat family",
    "example": "Explore short rewriting and structured extraction with a different model architecture.",
    "limitation": "Small-model facts and code can be wrong. The custom license has commercial-use conditions.",
    "languages": [
      "en",
      "zh",
      "multilingual"
    ],
    "languageLabel": "Multilingual \u00b7 including Chinese",
    "weightMB": 229.3,
    "format": "GGUF \u00b7 Q4_K_M",
    "runtime": "llama.cpp",
    "license": "LFM Open License v1.0",
    "licenseUrl": "https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/blob/657e078c94084481950a2d555a941481f715536b/LICENSE",
    "files": [
      "LFM2.5-350M-Q4_K_M.gguf"
    ],
    "setup": "Requires LFM2 architecture support and the correct chat template. Not benchmarked or integrated in Cove.",
    "modelUrl": "https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF",
    "filesUrl": "https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/tree/657e078c94084481950a2d555a941481f715536b",
    "source": "Publisher",
    "revision": "657e078c94084481950a2d555a941481f715536b"
  },
  {
    "id": "qwen3-chat",
    "name": "Qwen3 0.6B",
    "publisher": "Qwen \u00b7 bartowski conversion",
    "purpose": "write",
    "role": "Chat model",
    "availability": "explore",
    "benefit": "Explore a newer small multilingual chat model",
    "example": "Compare short writing and extraction behavior with another Qwen generation.",
    "limitation": "Thinking output can increase latency. Quality, stopping, and the template need separate evaluation.",
    "languages": [
      "en",
      "zh",
      "multilingual"
    ],
    "languageLabel": "Multilingual \u00b7 including Chinese",
    "weightMB": 484.2,
    "format": "GGUF \u00b7 Q4_K_M",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/Qwen/Qwen3-0.6B",
    "files": [
      "Qwen_Qwen3-0.6B-Q4_K_M.gguf"
    ],
    "setup": "Requires Qwen3 template support and an explicit thinking/non-thinking policy. This conversion is not installed or tested by Cove.",
    "modelUrl": "https://huggingface.co/Qwen/Qwen3-0.6B",
    "filesUrl": "https://huggingface.co/bartowski/Qwen_Qwen3-0.6B-GGUF/tree/60b85c0e3d8fe0f6474f406922a26d12aca4550d",
    "source": "Community conversion",
    "revision": "60b85c0e3d8fe0f6474f406922a26d12aca4550d"
  },
  {
    "id": "kokoro-en",
    "name": "Kokoro 82M v1.0 \u00b7 English",
    "publisher": "hexgrad \u00b7 sherpa-onnx conversion",
    "purpose": "speak",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Read English text aloud",
    "example": "Listen to answers with American or British voices.",
    "limitation": "Names and specialist terms may need pronunciation review.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 132.4,
    "format": "ONNX \u00b7 INT8",
    "runtime": "Bundled local speech runtime \u00b7 Apple Silicon",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/hexgrad/Kokoro-82M",
    "files": [
      "model.int8.onnx",
      "tokens.txt",
      "voices.bin",
      "lexicon-us-en.txt",
      "lexicon-gb-en.txt"
    ],
    "setup": "Cove downloads and verifies the complete model, voice, and language files. Choose a voice in On this Mac > Speech. Requires macOS 13.3 or later on Apple Silicon.",
    "modelUrl": "https://huggingface.co/hexgrad/Kokoro-82M",
    "filesUrl": "https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models",
    "source": "Community conversion",
    "revision": "72c347230107ef8a31098ec4d468a605244beef5f1ed00db97efa13518800653"
  },
  {
    "id": "opus-zh-en",
    "name": "OPUS-MT ZH-EN",
    "publisher": "Helsinki-NLP",
    "purpose": "translate",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Translate Chinese into English",
    "example": "Create an English version of a short Chinese passage offline.",
    "limitation": "Direction-specific translation. Names, terminology, and formatting can be mistranslated.",
    "languages": [
      "en",
      "zh"
    ],
    "languageLabel": "Chinese \u2192 English",
    "weightMB": 113.1,
    "format": "ONNX \u00b7 INT8 encoder + decoder",
    "runtime": "ONNX Runtime",
    "license": "CC-BY-4.0",
    "licenseUrl": "https://huggingface.co/Helsinki-NLP/opus-mt-zh-en",
    "files": [
      "onnx/encoder_model_quantized.onnx",
      "onnx/decoder_model_merged_quantized.onnx"
    ],
    "setup": "Requires both networks, matching SentencePiece/tokenizer files, and autoregressive decoding. The reverse direction uses a separate model.",
    "modelUrl": "https://huggingface.co/Helsinki-NLP/opus-mt-zh-en",
    "filesUrl": "https://huggingface.co/Xenova/opus-mt-zh-en/tree/39d480d52a9ea3065a1f117adfe4dbc55de10e6f",
    "source": "Community conversion",
    "revision": "39d480d52a9ea3065a1f117adfe4dbc55de10e6f"
  },
  {
    "id": "modnet-portrait",
    "name": "MODNet",
    "publisher": "ZHKKKe \u00b7 Xenova conversion",
    "purpose": "vision",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Separate a portrait from its background",
    "example": "Estimate a foreground matte for a person in a picture.",
    "limitation": "Designed for portraits; it is not general object selection or image generation.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 6.6,
    "format": "ONNX \u00b7 INT8",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://github.com/ZHKKKe/MODNet/blob/master/LICENSE",
    "files": [
      "onnx/model_quantized.onnx"
    ],
    "setup": "Requires matching resize, RGB normalization, and alpha-matte postprocessing.",
    "modelUrl": "https://github.com/ZHKKKe/MODNet",
    "filesUrl": "https://huggingface.co/Xenova/modnet/tree/fa2fa546052fba4c08921230a26cc69a333fca12",
    "source": "Community conversion",
    "revision": "fa2fa546052fba4c08921230a26cc69a333fca12"
  },
  {
    "id": "detr-objects",
    "name": "DETR ResNet 50",
    "publisher": "Meta \u00b7 Xenova conversion",
    "purpose": "vision",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Locate common objects in a picture",
    "example": "Return bounding boxes and labels for common object categories.",
    "limitation": "Uses a fixed set of classes. Small or unusual objects may be missed.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 43.1,
    "format": "ONNX \u00b7 INT8",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/facebook/detr-resnet-50",
    "files": [
      "onnx/model_quantized.onnx"
    ],
    "setup": "Requires the matching image processor and coordinate/score postprocessing. This is detection, not OCR or image chat.",
    "modelUrl": "https://huggingface.co/facebook/detr-resnet-50",
    "filesUrl": "https://huggingface.co/Xenova/detr-resnet-50/tree/8be7ab59ff663484ee9ba2e8d8f267330d5ad03e",
    "source": "Community conversion",
    "revision": "8be7ab59ff663484ee9ba2e8d8f267330d5ad03e"
  },
  {
    "id": "multilingual-e5",
    "name": "Multilingual E5 Small",
    "publisher": "intfloat",
    "purpose": "search",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Search Chinese and multilingual material",
    "example": "Match a question to related passages across multilingual documents.",
    "limitation": "Needs query and passage prefixes. Similarity is not answer confidence.",
    "languages": [
      "en",
      "zh",
      "multilingual"
    ],
    "languageLabel": "Multilingual \u00b7 including Chinese",
    "weightMB": 118.3,
    "format": "ONNX \u00b7 INT8",
    "runtime": "ONNX Runtime",
    "license": "MIT",
    "licenseUrl": "https://huggingface.co/intfloat/multilingual-e5-small",
    "files": [
      "onnx/model_quantized.onnx"
    ],
    "setup": "Requires the original tokenizer, mean pooling, normalization, and query:/passage: prefixes. These converted weights are a separate artifact.",
    "modelUrl": "https://huggingface.co/intfloat/multilingual-e5-small",
    "filesUrl": "https://huggingface.co/Xenova/multilingual-e5-small/tree/761b726dd34fb83930e26aab4e9ac3899aa1fa78",
    "source": "Community conversion",
    "revision": "761b726dd34fb83930e26aab4e9ac3899aa1fa78"
  },
  {
    "id": "multilingual-minilm",
    "name": "Multilingual MiniLM L12",
    "publisher": "Sentence Transformers",
    "purpose": "search",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Search notes across languages",
    "example": "Find related passages in collections written in several languages.",
    "limitation": "Test retrieval on your own languages and documents. This is an embedding model, not a chat model.",
    "languages": [
      "en",
      "multilingual"
    ],
    "languageLabel": "Multilingual \u00b7 50 languages",
    "weightMB": 118.4,
    "format": "ONNX \u00b7 INT8 ARM64",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2",
    "files": [
      "onnx/model_qint8_arm64.onnx"
    ],
    "setup": "Requires the matching tokenizer, normalization, and mean-pooling configuration. The selected export targets ARM64.",
    "modelUrl": "https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2",
    "filesUrl": "https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2/tree/e8f8c211226b894fcb81acc59f3b34ba3efd5f42",
    "source": "Publisher",
    "revision": "e8f8c211226b894fcb81acc59f3b34ba3efd5f42"
  },
  {
    "id": "minilm-search",
    "name": "all-MiniLM-L6-v2",
    "publisher": "Sentence Transformers",
    "purpose": "search",
    "role": "Tool",
    "benefit": "Search English notes and documents",
    "example": "Retrieve related passages from a collection of English notes.",
    "limitation": "English-focused; use a Chinese model for Chinese documents.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 23.0,
    "format": "ONNX \u00b7 INT8 ARM64",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "files": [
      "onnx/model_qint8_arm64.onnx"
    ],
    "setup": "Use the ARM64 variant for Apple Silicon, together with the repository's tokenizer, configuration, and pooling settings.",
    "modelUrl": "https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2",
    "filesUrl": "https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/tree/1110a243fdf4706b3f48f1d95db1a4f5529b4d41",
    "source": "Publisher",
    "availability": "explore",
    "licenseUrl": "https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2",
    "revision": "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
  },
  {
    "id": "minilm-rerank",
    "name": "MS MARCO MiniLM L6 v2",
    "publisher": "Sentence Transformers",
    "purpose": "rerank",
    "role": "Tool",
    "benefit": "Put more relevant search results first",
    "example": "Score a shortlist of English passages against your question.",
    "limitation": "Needs initial search results; does not search or write answers by itself.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 23.2,
    "format": "ONNX \u00b7 INT8 ARM64",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "files": [
      "onnx/model_qint8_arm64.onnx"
    ],
    "setup": "Requires tokenizer and configuration from the same repository. This is a reranker, not an embedding model.",
    "modelUrl": "https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2",
    "filesUrl": "https://huggingface.co/cross-encoder/ms-marco-MiniLM-L-6-v2/tree/233902d25c440f23af6f7d6e94d2946bac0bee0a",
    "source": "Publisher",
    "availability": "explore",
    "licenseUrl": "https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2",
    "revision": "233902d25c440f23af6f7d6e94d2946bac0bee0a"
  },
  {
    "id": "whisper-tiny",
    "name": "Whisper Tiny INT8",
    "publisher": "OpenAI / sherpa-onnx",
    "purpose": "voice",
    "role": "Tool",
    "benefit": "Turn short voice notes into text",
    "example": "Transcribe a short recording locally before working with its text.",
    "limitation": "Accuracy varies by language and recording quality. Tiny can miss words in difficult audio.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual",
    "weightMB": 103.6,
    "format": "ONNX \u00b7 INT8",
    "runtime": "sherpa-onnx",
    "license": "MIT",
    "files": [
      "tiny-encoder.int8.onnx",
      "tiny-decoder.int8.onnx",
      "tiny-tokens.txt"
    ],
    "setup": "Open Transcribe audio in Chat tools or use this model here.",
    "modelUrl": "https://huggingface.co/openai/whisper-tiny",
    "filesUrl": "https://huggingface.co/csukuangfj/sherpa-onnx-whisper-tiny/tree/65176e2deb88badc814a94058666cadccc29b61c",
    "source": "Community conversion",
    "availability": "ready",
    "licenseUrl": "https://github.com/openai/whisper",
    "revision": "65176e2deb88badc814a94058666cadccc29b61c"
  },
  {
    "id": "whisper-base",
    "name": "Whisper Base INT8",
    "publisher": "OpenAI / sherpa-onnx",
    "purpose": "voice",
    "role": "Tool",
    "benefit": "Transcribe multilingual recordings locally",
    "example": "Compare transcription quality with Tiny on your own recordings.",
    "limitation": "Uses more resources than Tiny; noisy audio and names still need review.",
    "languages": [
      "en",
      "zh",
      "ja",
      "multilingual"
    ],
    "languageLabel": "Multilingual",
    "weightMB": 160.6,
    "format": "ONNX \u00b7 INT8",
    "runtime": "sherpa-onnx",
    "license": "MIT",
    "files": [
      "base-encoder.int8.onnx",
      "base-decoder.int8.onnx",
      "base-tokens.txt"
    ],
    "setup": "Open Transcribe audio in Chat tools or use this model here.",
    "modelUrl": "https://huggingface.co/openai/whisper-base",
    "filesUrl": "https://huggingface.co/csukuangfj/sherpa-onnx-whisper-base/tree/bb53ee204431c90d314c1cc08d28d23e5b7927cc",
    "source": "Community conversion",
    "availability": "ready",
    "licenseUrl": "https://github.com/openai/whisper",
    "revision": "bb53ee204431c90d314c1cc08d28d23e5b7927cc"
  },
  {
    "id": "pp-lcnet-doc-ori",
    "name": "PP-LCNet x1.0 Doc Ori",
    "publisher": "PaddlePaddle",
    "purpose": "ocr",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Identify the upright direction of a photographed page.",
    "example": "Check a sideways scan before extracting text.",
    "limitation": "Detects quarter turns only.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 6.789,
    "format": "ONNX",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/PaddlePaddle/PP-LCNet_x1_0_doc_ori_onnx",
    "files": [
      "inference.onnx",
      "inference.yml"
    ],
    "setup": "Install on Apple Silicon with macOS 13.3 or later and choose Orient a page.",
    "modelUrl": "https://huggingface.co/PaddlePaddle/PP-LCNet_x1_0_doc_ori_onnx",
    "filesUrl": "https://huggingface.co/PaddlePaddle/PP-LCNet_x1_0_doc_ori_onnx/tree/7330ab7039123e46af2dc03154b9969aa412c61d",
    "source": "Publisher",
    "revision": "7330ab7039123e46af2dc03154b9969aa412c61d"
  },
  {
    "id": "slanet-plus",
    "name": "SLANet Plus",
    "publisher": "PaddlePaddle",
    "purpose": "ocr",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Recover rows, columns and spans from one cropped table.",
    "example": "Copy price lists into a spreadsheet.",
    "limitation": "Cell text needs PP-OCRv6 Small. Check merged cells.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 7.784,
    "format": "ONNX",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/PaddlePaddle/SLANet_plus_onnx",
    "files": [
      "inference.onnx",
      "inference.yml"
    ],
    "setup": "Install on Apple Silicon with macOS 13.3 or later and choose Extract a table.",
    "modelUrl": "https://huggingface.co/PaddlePaddle/SLANet_plus_onnx",
    "filesUrl": "https://huggingface.co/PaddlePaddle/SLANet_plus_onnx/tree/7dbe640e127602bf506815e822c09758de73c482",
    "source": "Publisher",
    "revision": "7dbe640e127602bf506815e822c09758de73c482"
  },
  {
    "id": "gtcrn",
    "name": "GTCRN",
    "publisher": "Xiaobin Rong",
    "purpose": "audio",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Reduce background noise in voice recordings.",
    "example": "Clean a voice memo before transcription.",
    "limitation": "Speech processing can change music and quiet sounds.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 0.536,
    "format": "ONNX",
    "runtime": "ONNX Runtime",
    "license": "MIT",
    "licenseUrl": "https://huggingface.co/OpenVoiceOS-Model-Exports/gtcrn",
    "files": [
      "gtcrn_simple.onnx"
    ],
    "setup": "Install on Apple Silicon with macOS 13.3 or later and choose Clean up audio.",
    "modelUrl": "https://github.com/Xiaobin-Rong/gtcrn",
    "filesUrl": "https://huggingface.co/OpenVoiceOS-Model-Exports/gtcrn/tree/eeba5e9636e7e0aad93b25fad17471a9646d2640",
    "source": "Community conversion",
    "revision": "eeba5e9636e7e0aad93b25fad17471a9646d2640"
  },
  {
    "id": "silero-vad",
    "name": "Silero VAD",
    "publisher": "Silero",
    "purpose": "audio",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Locate speech intervals in an audio file.",
    "example": "Jump to a spoken phrase or transcribe each segment.",
    "limitation": "Times are approximate. Does not identify speakers.",
    "languages": [
      "multilingual"
    ],
    "languageLabel": "Multilingual",
    "weightMB": 2.329,
    "format": "ONNX",
    "runtime": "ONNX Runtime",
    "license": "MIT",
    "licenseUrl": "https://huggingface.co/Arm/silero-vad-fp32-onnx",
    "files": [
      "silero_vad.onnx",
      "silero_vad.onnx.license"
    ],
    "setup": "Install on Apple Silicon with macOS 13.3 or later and choose Find speech.",
    "modelUrl": "https://github.com/snakers4/silero-vad",
    "filesUrl": "https://huggingface.co/Arm/silero-vad-fp32-onnx/tree/3f0e26baba5e8e1eb1ac97ad7e33a472f2316688",
    "source": "Community conversion",
    "revision": "3f0e26baba5e8e1eb1ac97ad7e33a472f2316688"
  },
  {
    "id": "sam21-tiny",
    "name": "SAM 2.1 Hiera Tiny INT8",
    "publisher": "Meta",
    "purpose": "vision",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Isolate a subject with positive and negative points.",
    "example": "Make a transparent sticker from a photo.",
    "limitation": "Fine edges may need extra points.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 61.973,
    "format": "ONNX",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX",
    "files": [
      "onnx/vision_encoder_int8.onnx",
      "onnx/vision_encoder_int8.onnx_data",
      "onnx/prompt_encoder_mask_decoder_int8.onnx",
      "onnx/prompt_encoder_mask_decoder_int8.onnx_data",
      "config.json",
      "preprocessor_config.json",
      "processor_config.json"
    ],
    "setup": "Install on Apple Silicon with macOS 13.3 or later and choose Select an object.",
    "modelUrl": "https://huggingface.co/facebook/sam2.1-hiera-tiny",
    "filesUrl": "https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/tree/b9034919d2d898944252ac8984061e0efa48ed21",
    "source": "Community conversion",
    "revision": "b9034919d2d898944252ac8984061e0efa48ed21"
  },
  {
    "id": "pp-doclayout-v3",
    "name": "PP-DocLayoutV3",
    "publisher": "PaddlePaddle",
    "purpose": "ocr",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Locate text, figures, headings and tables in reading order.",
    "example": "Find tables in a multi-column report.",
    "limitation": "Regions describe the page structure. Text needs OCR.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 130.504,
    "format": "ONNX",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/PaddlePaddle/PP-DocLayoutV3_onnx",
    "files": [
      "inference.onnx",
      "inference.yml"
    ],
    "setup": "Install on Apple Silicon with macOS 13.3 or later and choose Analyze page layout.",
    "modelUrl": "https://huggingface.co/PaddlePaddle/PP-DocLayoutV3_onnx",
    "filesUrl": "https://huggingface.co/PaddlePaddle/PP-DocLayoutV3_onnx/tree/46bbdf188bb0a772c08aed74882ce7e51a8f1ea6",
    "source": "Publisher",
    "revision": "46bbdf188bb0a772c08aed74882ce7e51a8f1ea6"
  },
  {
    "id": "uvdoc",
    "name": "UVDoc",
    "publisher": "PaddlePaddle",
    "purpose": "ocr",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Reduce perspective and curvature in photographed pages.",
    "example": "Straighten a bent book page before OCR.",
    "limitation": "Warping may distort illustrations. Inspect the preview.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 31.684,
    "format": "ONNX",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/PaddlePaddle/UVDoc_onnx",
    "files": [
      "inference.onnx",
      "inference.yml"
    ],
    "setup": "Install on Apple Silicon with macOS 13.3 or later and choose Flatten a page.",
    "modelUrl": "https://huggingface.co/PaddlePaddle/UVDoc_onnx",
    "filesUrl": "https://huggingface.co/PaddlePaddle/UVDoc_onnx/tree/3bcf535371727d11e783101f79a504c68848aae3",
    "source": "Publisher",
    "revision": "3bcf535371727d11e783101f79a504c68848aae3"
  },
  {
    "id": "depth-anything-v2-small",
    "name": "Depth Anything V2 Small INT8",
    "publisher": "Depth Anything",
    "purpose": "vision",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Produce a relative depth map from one image.",
    "example": "Separate near and distant objects for background effects.",
    "limitation": "Depth values are relative to this image.",
    "languages": [
      "independent"
    ],
    "languageLabel": "Language-independent",
    "weightMB": 27.259,
    "format": "ONNX",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/onnx-community/depth-anything-v2-small",
    "files": [
      "onnx/model_int8.onnx",
      "config.json",
      "preprocessor_config.json"
    ],
    "setup": "Install on Apple Silicon with macOS 13.3 or later and choose Estimate depth.",
    "modelUrl": "https://huggingface.co/depth-anything/Depth-Anything-V2-Small-hf",
    "filesUrl": "https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d",
    "source": "Community conversion",
    "revision": "4472b7362082ad9968fee890ca0f1e5aca36b93d"
  },
  {
    "id": "siglip2-base",
    "name": "SigLIP 2 Base 224 INT8",
    "publisher": "Google",
    "purpose": "vision",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Compare images with descriptions or example images.",
    "example": "Find a landscape in a set of selected photos.",
    "limitation": "Short descriptions work best. Scores express similarity.",
    "languages": [
      "multilingual"
    ],
    "languageLabel": "Multilingual",
    "weightMB": 416.644,
    "format": "ONNX",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX",
    "files": [
      "onnx/text_model_int8.onnx",
      "onnx/vision_model_int8.onnx",
      "config.json",
      "preprocessor_config.json",
      "tokenizer.json",
      "tokenizer_config.json",
      "special_tokens_map.json",
      "tokenizer.model"
    ],
    "setup": "Install on Apple Silicon with macOS 13.3 or later and choose Match images and text.",
    "modelUrl": "https://huggingface.co/google/siglip2-base-patch16-224",
    "filesUrl": "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/tree/dedd1e35000301332db9d8d769b3c0f9d5af72ad",
    "source": "Community conversion",
    "revision": "dedd1e35000301332db9d8d769b3c0f9d5af72ad"
  },
  {
    "id": "qwen3-reranker-06b",
    "name": "Qwen3 Reranker 0.6B Q8_0",
    "publisher": "Qwen",
    "purpose": "rerank",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Order selected passages by relevance to a question.",
    "example": "Find supporting evidence among similar paragraphs.",
    "limitation": "Scores order the candidates and cannot verify facts.",
    "languages": [
      "multilingual"
    ],
    "languageLabel": "Multilingual",
    "weightMB": 639.153,
    "format": "GGUF Q8_0",
    "runtime": "llama.cpp",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/ggml-org/Qwen3-Reranker-0.6B-Q8_0-GGUF",
    "files": [
      "qwen3-reranker-0.6b-q8_0.gguf"
    ],
    "setup": "Install on Apple Silicon with macOS 13.3 or later and choose Rank passages.",
    "modelUrl": "https://huggingface.co/Qwen/Qwen3-Reranker-0.6B",
    "filesUrl": "https://huggingface.co/ggml-org/Qwen3-Reranker-0.6B-Q8_0-GGUF/tree/a02f48bb4f057028298c21fa033da2b30d7742d5",
    "source": "Community conversion",
    "revision": "a02f48bb4f057028298c21fa033da2b30d7742d5"
  },
  {
    "id": "sentiment",
    "name": "DistilBERT SST-2",
    "publisher": "Hugging Face \u00b7 Xenova conversion",
    "purpose": "classify",
    "role": "Tool",
    "availability": "explore",
    "benefit": "Tag the sentiment of English text",
    "example": "Label a short English review as positive or negative.",
    "limitation": "Binary review sentiment is not an emotion detector. Sarcasm and other domains can be misclassified.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 67.6,
    "format": "ONNX \u00b7 INT8",
    "runtime": "ONNX Runtime",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/distilbert/distilbert-base-uncased-finetuned-sst-2-english",
    "files": [
      "onnx/model_quantized.onnx"
    ],
    "setup": "Requires the matching tokenizer and class labels. Long documents need explicit segmentation.",
    "modelUrl": "https://huggingface.co/distilbert/distilbert-base-uncased-finetuned-sst-2-english",
    "filesUrl": "https://huggingface.co/Xenova/distilbert-base-uncased-finetuned-sst-2-english/tree/0b6928efcb76139cae2c6881d49cda67fe119f42",
    "source": "Community conversion",
    "revision": "0b6928efcb76139cae2c6881d49cda67fe119f42"
  },
  {
    "id": "kitten-nano-en",
    "name": "Kitten TTS Nano 0.8 \u00b7 INT8",
    "publisher": "KittenML \u00b7 sherpa-onnx conversion",
    "purpose": "speak",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Add a tiny English reading voice",
    "example": "Read short answers with an eight-voice, 31 MB download.",
    "limitation": "English only. The smallest download trades naturalness for size.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 31.2,
    "format": "ONNX \u00b7 INT8",
    "runtime": "Bundled local speech runtime \u00b7 Apple Silicon",
    "license": "Apache-2.0",
    "licenseUrl": "https://huggingface.co/KittenML/kitten-tts-nano-0.8",
    "files": [
      "model.int8.onnx",
      "tokens.txt",
      "voices.bin"
    ],
    "setup": "Cove downloads and verifies the complete model, voice, and language files. Choose a voice in On this Mac > Speech. Requires macOS 13.3 or later on Apple Silicon.",
    "modelUrl": "https://huggingface.co/KittenML/kitten-tts-nano-0.8",
    "filesUrl": "https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models",
    "source": "Community conversion",
    "revision": "6fa5be852612ce761094ba74ee6123b4fc4acfefa79bf64dc63acae4a83af2fd"
  },
  {
    "id": "melo-zh-en",
    "name": "MeloTTS \u00b7 Chinese + English",
    "publisher": "MyShell \u00b7 sherpa-onnx conversion",
    "purpose": "speak",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Read Chinese and English with one voice",
    "example": "Use one Mandarin voice for bilingual reading.",
    "limitation": "One preset voice. Long passages are read in sections.",
    "languages": [
      "zh",
      "en"
    ],
    "languageLabel": "Chinese and English",
    "weightMB": 167.0,
    "format": "ONNX \u00b7 bilingual bundle",
    "runtime": "Bundled local speech runtime \u00b7 Apple Silicon",
    "license": "MIT",
    "licenseUrl": "https://github.com/myshell-ai/MeloTTS",
    "files": [
      "model.onnx",
      "tokens.txt",
      "lexicon.txt",
      "date.fst",
      "number.fst",
      "phone.fst",
      "new_heteronym.fst"
    ],
    "setup": "Cove downloads and verifies the complete model, voice, and language files. Choose a voice in On this Mac > Speech. Requires macOS 13.3 or later on Apple Silicon.",
    "modelUrl": "https://github.com/myshell-ai/MeloTTS",
    "filesUrl": "https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models",
    "source": "Community conversion",
    "revision": "e58351ed7149f290a54534538badd4077cdbe6fddc964b24d0bee870415d1514"
  },
  {
    "id": "pocket-tts-en",
    "name": "Pocket TTS 18M \u00b7 Preset voices",
    "publisher": "Kyutai",
    "purpose": "speak",
    "role": "Tool",
    "availability": "ready",
    "benefit": "Try expressive English voices",
    "example": "Read answers with Alba, Anna, or Bill Boerst, entirely offline.",
    "limitation": "English preset voices only. Voice cloning is not included.",
    "languages": [
      "en"
    ],
    "languageLabel": "English",
    "weightMB": 125.4,
    "format": "Safetensors \u00b7 preset voices",
    "runtime": "Bundled local speech runtime \u00b7 Apple Silicon",
    "license": "CC-BY-4.0",
    "licenseUrl": "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning",
    "files": [
      "alba.safetensors",
      "anna.safetensors",
      "bill_boerst.safetensors",
      "model.safetensors",
      "tokenizer.model"
    ],
    "setup": "Cove downloads and verifies the complete model, voice, and language files. Choose a voice in On this Mac > Speech. Requires macOS 13.3 or later on Apple Silicon.",
    "modelUrl": "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning",
    "filesUrl": "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/tree/a7056f505a4a8ca72d8b5fb1440071d6f1a35739/languages/english_18m_2026-10",
    "source": "Publisher",
    "revision": "c3a28c28abac59e9d9caf9a4053a0e5d9677c181b15e7c1f1e3566a67c951c12"
  }
] satisfies LocalModel[];
