# Third-party notices

Cove's MIT license applies to this repository's code. Dependencies, toolchains, and platform components retain their own licenses and notices.

The JavaScript dependency graph is recorded in `pnpm-lock.yaml`; the Go dependency graph is recorded in `services/local-service/go.mod` and `go.sum`. Builds collect installed JavaScript production dependency license texts into the web assets. macOS packaging also includes Go module notices and the Go standard library license in `Contents/Resources/THIRD_PARTY_LICENSES.txt`. Review the resolved packages' licenses before redistribution. This document is a navigation aid, not a replacement for those license texts.

Major components include React, Headless UI, Lucide, Tailwind CSS, Vite, TypeScript, Vitest, the NearAI inference SDK and its cryptographic dependencies, modernc.org/sqlite, and Keybase's Go Keychain adapter. The NearAI SDK and transitive cryptographic packages are bundled into the Chat Surface; preserve generated license notices when distributing it.

Formula rendering bundles [KaTeX](https://katex.org/) 0.19.1, its stylesheet, and fonts (MIT, Khan Academy and other contributors). Its installed license is included by the production dependency notice collector.

Model brand SVGs are selected assets from [LobeHub Icons](https://github.com/lobehub/lobe-icons), pinned to `@lobehub/icons-static-svg@1.103.0` (MIT, Copyright 2023 LobeHub). Their license is retained in `apps/web/public/assets/model-icons/LICENSE.txt` and included by the notice collector. Logos identify model brands and do not imply endorsement.

Phone pairing uses [Pion WebRTC](https://github.com/pion/webrtc) and related Pion transport modules (MIT). The bundled third-party license file includes notices for the linked Go modules.

Local PDF text extraction uses `github.com/ledongthuc/pdf` (BSD-3-Clause), derived from `rsc/pdf`. Its pinned revision is recorded in `go.mod` and its license is included by the macOS package's Go notice collector.

Webpage text extraction uses `codeberg.org/readeck/go-readability/v2` (MIT), with HTML and character-encoding support from `golang.org/x/net` and `golang.org/x/text` (BSD-3-Clause). Resolved versions and transitive dependencies are recorded in the Go module files and included by the Go notice collector.

Native inference bundles the official ARM64 [llama.cpp b12606](https://github.com/ggml-org/llama.cpp/releases/tag/b12606) runtime (MIT). The archive URL and SHA-256 are pinned in `scripts/prepare-inference-runtime.mjs`; packaging retains its license in `Contents/Resources/inference/LICENSE` and signs the executable and libraries.

Model weights are downloaded separately rather than included in the app. The managed BGE Small Chinese v1.5 Q8_0 conversion is published by CompendiumLabs from BAAI's MIT-licensed model; Qwen2.5 0.5B Instruct Q4_K_M is published by Qwen under Apache-2.0. Exact immutable revisions, files, sizes, and hashes are recorded in `services/local-service/internal/localmodels/models.go`; the discovery cards link to publisher and conversion notices.

The optional Qwen3 0.6B Abliterated Q5_K_M GGUF is published by [mlabonne](https://huggingface.co/mlabonne/Qwen3-0.6B-abliterated-GGUF), derived from Qwen3 0.6B, and declares Apache-2.0. It is downloaded separately with its own pinned revision and SHA-256.

Cove continues the supplied Secure Chat / TBD codebase. Historical architecture decisions retain references to the TeamPulse architecture that informed the original Launcher design.

## Local speech

The separately invoked speech adapters and runtimes include sherpa-onnx (Apache-2.0), ONNX Runtime (MIT), Pocket TTS (MIT), and eSpeak NG (GPL-3.0-or-later). Cove's combined speech IPC adapter is GPL-3.0-or-later as identified in its source; the remaining Cove application retains its existing license. Native packages retain the GPL text, source/build references, and eSpeak source. Model licenses are separate: Kokoro/Kitten Apache-2.0, Melo MIT, and Pocket preset weights CC-BY-4.0, and Supertonic 3 Open RAIL-M. See [speech notices](scripts/native/SPEECH_NOTICES.md) and [local speech](docs/local-speech.md).


## Reviewed local tools

Optional downloads include PaddlePaddle PP-LCNet Doc Ori, SLANet Plus,
PP-DocLayoutV3 and UVDoc, Meta SAM 2.1 Hiera Tiny, Depth Anything V2 Small,
Google SigLIP 2 Base and Qwen3 Reranker 0.6B (Apache-2.0), plus GTCRN and
Silero VAD (MIT). The [catalog](docs/local-model-catalog.md) links to the
exact publisher and community exports and their license information.
The Mac package contains the processing runtimes. Users install weights
separately.

## Local image generation and vision

The Mac package includes the MIT-licensed stable-diffusion.cpp library and ggml notices in `Contents/Resources/diffusion`. The archive and matching C header are pinned in `scripts/prepare-image-runtime.mjs`. [Upstream runtime release](https://github.com/leejet/stable-diffusion.cpp/releases/tag/master-694-276025e)

SD-Turbo is powered by Stability AI. Downloads are optional and link to their model terms in Discover. The pinned model sources, quantizations, projector files, and publisher licenses are listed in the [model catalog](docs/local-model-catalog.md).

The pixel worker uses Candle, ONNX Runtime and Hugging Face Tokenizers. Its packaging step collects the locked Rust dependency notices. UbaNova-32 is by Muhammad Fahril Irkham. The model publishers' terms and data provenance are linked in the [local model catalog](docs/local-model-catalog.md).

The offline Chinese-English term index for installed App suggestions is adapted from CC-CEDICT under CC BY-SA 4.0. The macOS package includes its attribution and license link. [Index provenance and generation instructions](services/local-service/internal/chat/terms/NOTICE.txt)

## Camera face effects

The optional camera overlay bundles the convolution weights from [YuNet 2023mar](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) in OpenCV Zoo. The upstream file is `face_detection_yunet_2023mar.onnx` with SHA-256 `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`. Its license follows.

MIT License

Copyright (c) 2020 Shiqi Yu <shiqi.yu@gmail.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Camera portrait segmentation

Google MediaPipe Selfie Segmentation (general)
Tingbo Hou, Siargy Pisarchyk and Karthik Raveendran, Google, 2021.
https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite
SHA-256: 191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b
Distributed as raw float16 kernels followed by biases for each convolution in graph order.
Modified to use 256 x 192 planar features and edge-aware canvas mask processing.

                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
