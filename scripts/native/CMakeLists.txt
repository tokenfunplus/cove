cmake_minimum_required(VERSION 3.20)
project(cove_processing LANGUAGES C CXX OBJCXX)

add_subdirectory("${WHISPER_SOURCE}" whisper EXCLUDE_FROM_ALL)
add_executable(cove-processing-worker processing-worker.mm)
set_target_properties(cove-processing-worker PROPERTIES
  OBJCXX_STANDARD 20 OBJCXX_STANDARD_REQUIRED YES
  BUILD_WITH_INSTALL_RPATH YES INSTALL_RPATH "@executable_path")
target_compile_options(cove-processing-worker PRIVATE -fobjc-arc)
target_include_directories(cove-processing-worker PRIVATE
  "${SPEECH_RUNTIME}" "${SPEECH_RUNTIME}/onnxruntime-osx-arm64-1.28.2/include")
target_link_libraries(cove-processing-worker PRIVATE whisper
  "${SPEECH_RUNTIME}/libsherpa-onnx-c-api.dylib" "${SPEECH_RUNTIME}/libonnxruntime.dylib"
  "-framework Foundation" "-framework AudioToolbox" "-framework CoreGraphics" "-framework ImageIO")
