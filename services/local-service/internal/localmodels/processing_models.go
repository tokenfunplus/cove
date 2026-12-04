package localmodels

import (
	"crypto/sha256"
	"encoding/hex"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

const WhisperSmallID = "whisper-small-int8"
const OCRModelID = "pp-ocrv6-small"
const BackgroundModelID = "birefnet-lite"

type processingAsset struct {
	persistence.BundleArtifact
	url string
}

func processingFile(name string, size int64, digest, url string) processingAsset {
	return processingAsset{BundleArtifact: persistence.BundleArtifact{Filename: name, SHA256: digest, Bytes: size}, url: url}
}

func processingModel(id, name, role, revision string, assets ...processingAsset) Model {
	digest := sha256.New()
	var size int64
	for _, asset := range assets {
		digest.Write([]byte(asset.SHA256))
		size += asset.Bytes
	}
	return Model{ID: id, Name: name, Role: role, Revision: revision, Bytes: size,
		SHA256: hex.EncodeToString(digest.Sum(nil)), Filename: assets[0].Filename, URL: assets[0].url, processing: assets}
}

const ocrDetRevision = "28fe5895c24fd108c19eb3e8479f4ab385fbfc62"
const ocrRecRevision = "b8f84f0b80c529de40b4fbb3544b84fa7233a513"
const ocrDetSource = "https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx/resolve/" + ocrDetRevision + "/"
const ocrRecSource = "https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/resolve/" + ocrRecRevision + "/"
const backgroundRevision = "de15b22ba131738a16dff04aab8bdf8dc32e3ac1"
const backgroundSource = "https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/" + backgroundRevision + "/"

func transcriptionModel(id, name, engine, revision string, assets ...processingAsset) Model {
	model := processingModel(id, name, "transcription", revision, assets...)
	model.transcriptionEngine = engine
	return model
}

func whisperModel(id, size, name, revision string, encoderBytes int64, encoderHash string, decoderBytes int64, decoderHash string) Model {
	source := "https://huggingface.co/csukuangfj/sherpa-onnx-whisper-" + size + "/resolve/" + revision + "/"
	encoder, decoder, tokens := size+"-encoder.int8.onnx", size+"-decoder.int8.onnx", size+"-tokens.txt"
	return transcriptionModel(id, name, "whisper", revision,
		processingFile(encoder, encoderBytes, encoderHash, source+encoder),
		processingFile(decoder, decoderBytes, decoderHash, source+decoder),
		processingFile(tokens, 816730, "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126", source+tokens),
	)
}

var whisperSmall = whisperModel(WhisperSmallID, "small", "Whisper Small INT8", "8f3c18b358db4d1f2fc1eae49d75cd20989e4309",
	112442483, "4cbe7b22fa9026b843b60a68640c747de05bafb1a11b57edc0e66c232d9f33a9",
	262226114, "acad50b5c782696e91b55914cc5ab4f756f1532f76e22aa6fc615f39fb69a8ee")
var whisperTiny = whisperModel("whisper-tiny", "tiny", "Whisper Tiny INT8", "65176e2deb88badc814a94058666cadccc29b61c",
	12937772, "d24fb083ae3b1041fc24e97971d60e280c9342201fbb67b0ab428a8b4a51a434",
	89855401, "d2fece8dd42771f1df975c6c0445770d0c292bf7547c2cae04a6c0cc57540925")
var whisperBase = whisperModel("whisper-base", "base", "Whisper Base INT8", "bb53ee204431c90d314c1cc08d28d23e5b7927cc",
	29120534, "0b8fb1304b6109976038efff5ace81720e00386f3ff6b54ee8c75291ca0a1e11",
	130672026, "9759d217388a01b3a4c7c15533201067b48ae819c4daafc8624e64b9409dc02d")

const whisperMediumRevision = "5359861c739e955e79d9a303bcbc70fb988958b1"

var whisperMedium = transcriptionModel("whisper-medium-q5-0", "Whisper Medium Q5_0", "whisper.cpp", whisperMediumRevision,
	processingFile("ggml-medium-q5_0.bin", 539212467, "19fea4b380c3a618ec4723c3eef2eb785ffba0d0538cf43f8f235e7b3b34220f",
		"https://huggingface.co/ggerganov/whisper.cpp/resolve/"+whisperMediumRevision+"/ggml-medium-q5_0.bin"),
)

const senseVoiceRevision = "2365baeacb507f821a0c8120fcee3d484dba7a07"
const senseVoiceSource = "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/" + senseVoiceRevision + "/"

var senseVoice = transcriptionModel("sensevoice", "SenseVoice Small", "sensevoice", senseVoiceRevision,
	processingFile("model.int8.onnx", 239233841, "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51", senseVoiceSource+"model.int8.onnx"),
	processingFile("tokens.txt", 315894, "f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc", senseVoiceSource+"tokens.txt"),
)
var paddleOCR = processingModel(OCRModelID, "PP-OCRv6 Small", "ocr", ocrRecRevision,
	processingFile("detector.onnx", 9880512, "d73e0058b7a8086bbd57f3d10b8bcd4ff95363f67e06e2762b5e814fe9c9410e", ocrDetSource+"inference.onnx"),
	processingFile("recognizer.onnx", 21159378, "5435fd747c9e0efe15a96d0b378d5bd157e9492ed8fd80edf08f30d02fa24634", ocrRecSource+"inference.onnx"),
	processingFile("recognizer.yml", 150579, "ab078671bb49f06228eadccd34f1bb501e157f7a047095ffb943ba81512c77d1", ocrRecSource+"inference.yml"),
)
var biRefNet = processingModel(BackgroundModelID, "BiRefNet Lite", "background_removal", backgroundRevision,
	processingFile("model.onnx", 224005088, "5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333", backgroundSource+"onnx/model.onnx"),
)

func (m Model) processingBundle() persistence.ModelBundle {
	bundle := persistence.ModelBundle{ID: m.ID, SHA256: m.SHA256}
	for _, asset := range m.processing {
		bundle.Artifacts = append(bundle.Artifacts, asset.BundleArtifact)
		bundle.Required = append(bundle.Required, asset.Filename)
	}
	return bundle
}
