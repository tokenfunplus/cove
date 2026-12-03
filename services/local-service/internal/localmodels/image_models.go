package localmodels

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"path/filepath"
	"strings"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

const SmolVLMID = "smolvlm2-500m"
const InternVLID = "internvl3-1b"
const DreamShaperID = "lcm-dreamshaper-v7"
const SDTurboID = "sd-turbo"
const imageRuntimeVersion = "master-694-276025e"

const visionRevision = "ccd7aae53bcb1997355c2f094959e72b3642ce17"
const visionSource = "https://huggingface.co/ggml-org/SmolVLM2-500M-Video-Instruct-GGUF/resolve/" + visionRevision + "/"

var smolVLM = Model{
	ID: SmolVLMID, Name: "SmolVLM2 500M", Role: "chat", Revision: visionRevision,
	Filename: "SmolVLM2-500M-Video-Instruct-Q8_0.gguf", URL: visionSource + "SmolVLM2-500M-Video-Instruct-Q8_0.gguf",
	SHA256: "6f67b8036b2469fcd71728702720c6b51aebd759b78137a8120733b4d66438bc", Bytes: 436808704 + 108785184,
	Projector: &persistence.BundleArtifact{Filename: "mmproj-SmolVLM2-500M-Video-Instruct-Q8_0.gguf", SHA256: "921dc7e259f308e5b027111fa185efcbf33db13f6e35749ddf7f5cdb60ef520b", Bytes: 108785184},
}

const internRevision = "c622c04f3b46dc8ef733ca64ffb25a800c4041cc"
const internSource = "https://huggingface.co/ggml-org/InternVL3-1B-Instruct-GGUF/resolve/" + internRevision + "/"

var internVL = Model{
	ID: InternVLID, Name: "InternVL3 1B", Role: "chat", Revision: internRevision,
	Filename: "InternVL3-1B-Instruct-Q8_0.gguf", URL: internSource + "InternVL3-1B-Instruct-Q8_0.gguf",
	SHA256: "e87f98e2945c91da1a324034143f2f3bad014dcf6b34d440fcf885c00704378f", Bytes: 675206560 + 332567840,
	Projector: &persistence.BundleArtifact{Filename: "mmproj-InternVL3-1B-Instruct-Q8_0.gguf", SHA256: "2d92c4d3dd95ae6a5974f48a1e6a77817ef6970b0eb09a48dd63ad95b69ea7e5", Bytes: 332567840},
}
var dreamShaper = Model{
	ID: DreamShaperID, Name: "LCM DreamShaper v7", Role: "text_to_image", Revision: "ae3fa73e105d5f848a4ef122e2ce14c92123bf1a",
	Filename: "LCM_Dreamshaper_v7-f16.gguf", URL: "https://huggingface.co/Steward/lcm-dreamshaper-v7-gguf/resolve/ae3fa73e105d5f848a4ef122e2ce14c92123bf1a/LCM_Dreamshaper_v7-f16.gguf",
	SHA256: "0642060766117fdeb8cae0ccdc73ee974ac5779be1112d0a82f2b965bbd00e15", Bytes: 2134675232,
}

var sdTurbo = Model{
	ID: SDTurboID, Name: "SD-Turbo", Role: "text_to_image", Revision: "0b5ee51e9a43b33b2d32865781719a85a2248c12",
	Filename: "sd_turbo_q4_0.gguf", URL: "https://huggingface.co/samoudi/sd-turbo-gguf/resolve/0b5ee51e9a43b33b2d32865781719a85a2248c12/sd_turbo_q4_0.gguf",
	SHA256: "d069ef2b2d3d5c2465662d706c242a1016db56163c109bd7e3008a94cdd00359", Bytes: 1847909248,
}

// A vision target is installable and removable as one atomic bundle.
func (m Model) visionBundle() persistence.ModelBundle {
	weights := persistence.BundleArtifact{Filename: m.Filename, SHA256: m.SHA256, Bytes: m.Bytes - m.Projector.Bytes}
	digest := sha256.Sum256([]byte(weights.SHA256 + m.Projector.SHA256))
	return persistence.ModelBundle{ID: m.ID, SHA256: fmt.Sprintf("%x", digest), Artifacts: []persistence.BundleArtifact{weights, *m.Projector}, Required: []string{weights.Filename, m.Projector.Filename}}
}

func (manager *Manager) downloadWeights(ctx context.Context, m Model, client *http.Client, progress func(int64)) error {
	if len(m.processing) > 0 {
		sources := make(map[string]string, len(m.processing))
		for _, asset := range m.processing {
			sources[asset.Filename] = asset.url
		}
		return manager.bundles.InstallResumable(ctx, m.processingBundle(), func(asset persistence.BundleArtifact, offset int64) (io.ReadCloser, bool, error) {
			return FetchArtifact(ctx, client, sources[asset.Filename], asset.Bytes, offset)
		}, progress)
	}
	if m.Projector != nil {
		base := strings.TrimSuffix(m.URL, m.Filename)
		return manager.bundles.InstallResumable(ctx, m.visionBundle(), func(asset persistence.BundleArtifact, offset int64) (io.ReadCloser, bool, error) {
			return FetchArtifact(ctx, client, base+asset.Filename, asset.Bytes, offset)
		}, progress)
	}
	return manager.files.Download(ctx, m.ID, m.SHA256, m.Bytes, func(offset int64) (io.ReadCloser, bool, error) {
		return FetchArtifact(ctx, client, m.URL, m.Bytes, offset)
	}, progress)
}

func (manager *Manager) workerWeights(ctx context.Context, m Model) (string, []string, error) {
	if m.Projector == nil {
		path, err := manager.files.Verify(ctx, m.ID, m.SHA256, m.Bytes)
		return path, nil, err
	}
	bundle := m.visionBundle()
	if err := manager.bundles.Verify(ctx, bundle); err != nil {
		return "", nil, err
	}
	dir := manager.bundles.Path(bundle)
	return filepath.Join(dir, m.Filename), []string{"--mmproj", filepath.Join(dir, m.Projector.Filename)}, nil
}
