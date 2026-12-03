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

const whisperRevision = "8f3c18b358db4d1f2fc1eae49d75cd20989e4309"
const whisperSource = "https://huggingface.co/csukuangfj/sherpa-onnx-whisper-small/resolve/" + whisperRevision + "/"
const ocrDetRevision = "28fe5895c24fd108c19eb3e8479f4ab385fbfc62"
const ocrRecRevision = "b8f84f0b80c529de40b4fbb3544b84fa7233a513"
const ocrDetSource = "https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx/resolve/" + ocrDetRevision + "/"
const ocrRecSource = "https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/resolve/" + ocrRecRevision + "/"
const backgroundRevision = "de15b22ba131738a16dff04aab8bdf8dc32e3ac1"
const backgroundSource = "https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/" + backgroundRevision + "/"

var whisperSmall = processingModel(WhisperSmallID, "Whisper Small INT8", "transcription", whisperRevision,
	processingFile("small-encoder.int8.onnx", 112442483, "4cbe7b22fa9026b843b60a68640c747de05bafb1a11b57edc0e66c232d9f33a9", whisperSource+"small-encoder.int8.onnx"),
	processingFile("small-decoder.int8.onnx", 262226114, "acad50b5c782696e91b55914cc5ab4f756f1532f76e22aa6fc615f39fb69a8ee", whisperSource+"small-decoder.int8.onnx"),
	processingFile("small-tokens.txt", 816730, "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126", whisperSource+"small-tokens.txt"),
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
