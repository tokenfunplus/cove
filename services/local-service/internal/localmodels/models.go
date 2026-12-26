// Package localmodels manages pinned model downloads and private inference workers.
package localmodels

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/downloadnetwork"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

const EmbeddingID = "bge-small-zh"
const MultilingualEmbeddingID = "qwen3-embedding-06b"
const ChatID = "qwen-small-chat"
const Qwen3AbliteratedID = "qwen3-abliterated-chat"
const Qwen15BID = "qwen25-1-5b-chat"
const QwenCoder15BID = "qwen25-coder-1-5b-chat"
const Gemma3ID = "gemma3-1b-chat"
const Qwen35TwoBID = "qwen35-2b-chat"
const LFM2ID = "lfm2-2-6b-chat"
const Ministral3ID = "ministral3-3b-chat"
const Qwen35FourBID = "qwen35-4b-chat"
const Gemma3FourBID = "gemma3-4b-chat"
const Phi4MiniID = "phi4-mini-chat"
const SmolLM3ID = "smollm3-3b-chat"
const RuntimeVersion = "b12606"

type Model struct {
	SpriteSize int                         `json:"sprite_size,omitempty"`
	Projector  *persistence.BundleArtifact `json:"projector,omitempty"`
	ID         string                      `json:"id"`
	Name       string                      `json:"name"`
	Role       string                      `json:"role"`
	Revision   string                      `json:"revision"`
	SHA256     string                      `json:"sha256"`
	Bytes      int64                       `json:"bytes"`
	URL        string                      `json:"source_url"`
	Filename   string                      `json:"filename"`

	processing          []processingAsset
	transcriptionEngine string
}

var Registry = append([]Model{
	{ID: EmbeddingID, Name: "BGE Small Chinese v1.5", Role: "embedding", Revision: "5bf683e6a1bd454bbb60ba051088c50731d63fcb", SHA256: "5a88d266870fbd27c6f329df60de80e2d4cf3bbd5e6f080bd5c1b2e5abb12039", Bytes: 26472640, Filename: "bge-small-zh-v1.5-q8_0.gguf", URL: "https://huggingface.co/CompendiumLabs/bge-small-zh-v1.5-gguf/resolve/5bf683e6a1bd454bbb60ba051088c50731d63fcb/bge-small-zh-v1.5-q8_0.gguf"},
	{ID: MultilingualEmbeddingID, Name: "Qwen3 Embedding 0.6B", Role: "embedding", Revision: "370f27d7550e0def9b39c1f16d3fbaa13aa67728", SHA256: "06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439", Bytes: 639150592, Filename: "Qwen3-Embedding-0.6B-Q8_0.gguf", URL: "https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/370f27d7550e0def9b39c1f16d3fbaa13aa67728/Qwen3-Embedding-0.6B-Q8_0.gguf"},
	{ID: ChatID, Name: "Qwen2.5 0.5B Instruct", Role: "chat", Revision: "9217f5db79a29953eb74d5343926648285ec7e67", SHA256: "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db", Bytes: 491400032, Filename: "qwen2.5-0.5b-instruct-q4_k_m.gguf", URL: "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf"},
	{ID: Qwen3AbliteratedID, Name: "Qwen3 0.6B Abliterated Q5_K_M", Role: "chat", Revision: "92351f431cfdd36f71149aaf072a6490a68e144e", SHA256: "5f850d7369a02a318da85cf9b5deac9ab3f2f1cfe01f4ba48b68f6f7a72db87b", Bytes: 444415104, Filename: "qwen3-0.6b-abliterated.q5_k_m.gguf", URL: "https://huggingface.co/mlabonne/Qwen3-0.6B-abliterated-GGUF/resolve/92351f431cfdd36f71149aaf072a6490a68e144e/qwen3-0.6b-abliterated.q5_k_m.gguf"},
	{ID: Qwen15BID, Name: "Qwen2.5 1.5B Instruct", Role: "chat", Revision: "91cad51170dc346986eccefdc2dd33a9da36ead9", SHA256: "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e", Bytes: 1117320736, Filename: "qwen2.5-1.5b-instruct-q4_k_m.gguf", URL: "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf"},
	{ID: QwenCoder15BID, Name: "Qwen2.5 Coder 1.5B Instruct", Role: "chat", Revision: "f86cb2c1fa58255f8052cc32aeede1b7482d4361", SHA256: "cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046", Bytes: 1117320768, Filename: "qwen2.5-coder-1.5b-instruct-q4_k_m.gguf", URL: "https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/f86cb2c1fa58255f8052cc32aeede1b7482d4361/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf"},
	{ID: Gemma3ID, Name: "Gemma 3 1B IT", Role: "chat", Revision: "116f76234503685a98f572982177b11d44ec8ff1", SHA256: "12bf0fff8815d5f73a3c9b586bd8fee8e7b248c935de70dec367679873d0f29d", Bytes: 806058496, Filename: "google_gemma-3-1b-it-Q4_K_M.gguf", URL: "https://huggingface.co/bartowski/google_gemma-3-1b-it-GGUF/resolve/116f76234503685a98f572982177b11d44ec8ff1/google_gemma-3-1b-it-Q4_K_M.gguf"},
	{ID: Qwen35TwoBID, Name: "Qwen3.5 2B", Role: "chat", Revision: "f6d5376be1edb4d416d56da11e5397a961aca8ae", SHA256: "1b04acba824817554f4ce23639bc8495ff70453b8fcb047900c731521021f2c1", Bytes: 2012012800, Filename: "Qwen3.5-2B-Q8_0.gguf", URL: "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q8_0.gguf"},
	{ID: LFM2ID, Name: "LFM2 2.6B", Role: "chat", Revision: "a759abdc5955d4ca97763e5cb7ff3940589ba898", SHA256: "9de6f14a0dc6be851d0a1ca60acc76fc98ae59ba92921c6da90dea95159a8f85", Bytes: 2110828768, Filename: "LFM2-2.6B-Q6_K.gguf", URL: "https://huggingface.co/LiquidAI/LFM2-2.6B-GGUF/resolve/a759abdc5955d4ca97763e5cb7ff3940589ba898/LFM2-2.6B-Q6_K.gguf"},
	{ID: Ministral3ID, Name: "Ministral 3 3B Instruct", Role: "chat", Revision: "7564922f37fa5bbb62b87f09a55c12f1f91d7a6a", SHA256: "fd46fc371ff0509bfa8657ac956b7de8534d7d9baaa4947975c0648c3aa397f4", Bytes: 2146497824, Filename: "Ministral-3-3B-Instruct-2512-Q4_K_M.gguf", URL: "https://huggingface.co/unsloth/Ministral-3-3B-Instruct-2512-GGUF/resolve/7564922f37fa5bbb62b87f09a55c12f1f91d7a6a/Ministral-3-3B-Instruct-2512-Q4_K_M.gguf"},
	{ID: Qwen35FourBID, Name: "Qwen3.5 4B", Role: "chat", Revision: "e87f176479d0855a907a41277aca2f8ee7a09523", SHA256: "d6981ab4d77ba712b48ef69d69042d75b5e39b9dce5fb5a5b054fd08e06afb95", Bytes: 2293388448, Filename: "Qwen3.5-4B-Q3_K_M.gguf", URL: "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q3_K_M.gguf"},
	{ID: Gemma3FourBID, Name: "Gemma 3 4B IT", Role: "chat", Revision: "5a3566e716d80f709ed7b79817eaf7733d2a1fce", SHA256: "cd0dc2ce517f0c2764a7a7d1274c935335fa56092bb62b39e06546fb599c382d", Bytes: 2098459776, Filename: "gemma-3-4b-it-Q3_K_M.gguf", URL: "https://huggingface.co/unsloth/gemma-3-4b-it-GGUF/resolve/5a3566e716d80f709ed7b79817eaf7733d2a1fce/gemma-3-4b-it-Q3_K_M.gguf"},
	{ID: Phi4MiniID, Name: "Phi-4 Mini Instruct", Role: "chat", Revision: "78eb92a46fc37e6b524df991ed9aca9bc6aa7b80", SHA256: "8eb40b196ca664365bb0012eac556e9700345fcf68b41cfc35e8bf4a47687653", Bytes: 2117532640, Filename: "Phi-4-mini-instruct-Q3_K_M.gguf", URL: "https://huggingface.co/unsloth/Phi-4-mini-instruct-GGUF/resolve/78eb92a46fc37e6b524df991ed9aca9bc6aa7b80/Phi-4-mini-instruct-Q3_K_M.gguf"},
	{ID: SmolLM3ID, Name: "SmolLM3 3B", Role: "chat", Revision: "a7bc17204c8a326d6bd6e466e076959eddae2025", SHA256: "4de907d2d388a5508fb7cb443a06effe14cce3518b0a78d3bdd9e74d9edce989", Bytes: 1915306528, Filename: "SmolLM3-3B-Q4_K_M.gguf", URL: "https://huggingface.co/unsloth/SmolLM3-3B-GGUF/resolve/a7bc17204c8a326d6bd6e466e076959eddae2025/SmolLM3-3B-Q4_K_M.gguf"},
	smolVLM, internVL, sdTurbo, dreamShaper, miniPixel, ubaNova, pixel32, pixelPartyXL, whisperSmall, whisperTiny, whisperBase, whisperMedium, senseVoice, paddleOCR, biRefNet,
}, toolModels...)

func IsChatModel(id string) bool {
	model, err := Lookup(id)
	return err == nil && model.Role == "chat"
}

type Status struct {
	Model
	SuggestedWriter bool     `json:"suggested_writer,omitempty"`
	State           string   `json:"state"`
	Downloaded      int64    `json:"downloaded_bytes"`
	Error           string   `json:"error,omitempty"`
	RuntimeReady    bool     `json:"runtime_ready"`
	RuntimeVersion  string   `json:"runtime_version"`
	WordTiming      []string `json:"word_timing,omitempty"`
}
type download struct {
	cancel context.CancelFunc
	done   chan struct{}
	status Status
}
type Manager struct {
	bundles              persistence.ModelBundles
	imageExecutable      string
	pixelExecutable      string
	processingExecutable string
	timingExecutable     string
	files                persistence.ModelFiles
	executable           string
	client               *http.Client
	network              *downloadnetwork.Service
	embeddingTimeout     time.Duration
	mu                   sync.Mutex
	mutations            sync.Mutex
	jobs                 map[string]*download
	gate                 chan struct{}
	workers              map[string]*worker
	lifetime             context.Context
	cancel               context.CancelFunc
	metrics              map[string]Measurement
}

func Lookup(id string) (Model, error) {
	for _, m := range Registry {
		if m.ID == id {
			return m, nil
		}
	}
	return Model{}, errors.New("This model is not available for local installation.")
}

func New(root, executable string) *Manager {
	ctx, cancel := context.WithCancel(context.Background())
	transport := http.DefaultTransport.(*http.Transport).Clone()
	client := &http.Client{Transport: transport, Timeout: 10 * time.Minute, CheckRedirect: func(request *http.Request, via []*http.Request) error {
		host := request.URL.Hostname()
		if len(via) > 8 || request.URL.Scheme != "https" || !(host == "huggingface.co" || strings.HasSuffix(host, ".hf.co") || strings.HasSuffix(host, ".huggingface.co")) {
			return errors.New("The model host redirected to an unsupported destination.")
		}
		return nil
	}}
	imageExecutable := os.Getenv("COVE_IMAGE_RUNTIME")
	if imageExecutable == "" {
		imageExecutable = filepath.Join(filepath.Dir(executable), "..", "diffusion", "cove-image-worker")
	}
	manager := &Manager{imageExecutable: imageExecutable, bundles: persistence.ModelBundles{Root: filepath.Join(root, "models")}, files: persistence.ModelFiles{Root: filepath.Join(root, "models")}, executable: executable, client: client, jobs: map[string]*download{}, gate: make(chan struct{}, 1), workers: map[string]*worker{}, lifetime: ctx, cancel: cancel, metrics: map[string]Measurement{}}
	speechDirectory := os.Getenv("COVE_SPEECH_RUNTIME")
	if speechDirectory == "" {
		speechDirectory = filepath.Join(filepath.Dir(executable), "..", "speech")
	}
	manager.SetProcessingRuntime(speechDirectory)
	manager.timingExecutable = wordTimingExecutable()
	manager.embeddingTimeout = 2 * time.Minute
	go manager.reapIdle()
	return manager
}

func DefaultRuntime(executable string) string {
	if override := os.Getenv("COVE_INFERENCE_RUNTIME"); override != "" {
		return override
	}
	return filepath.Join(filepath.Dir(executable), "inference", "llama-server")
}

// SetProcessingRuntime uses the same signed directory as the speech worker.
func (manager *Manager) SetProcessingRuntime(directory string) {
	manager.pixelExecutable = filepath.Join(directory, "cove-pixel-worker")
	manager.processingExecutable = filepath.Join(directory, "cove-processing-worker")
}

// PlatformSupported reports whether the host meets the bundled runtime minimum.
func PlatformSupported() bool { return platformSupported() }

func (manager *Manager) RuntimeReady() bool {
	if !platformSupported() {
		return false
	}
	return executableReady(manager.executable)
}
func executableReady(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular() && info.Mode()&0111 != 0
}
func (manager *Manager) runtimeFor(m Model) (bool, string) {
	if m.ID == PixelPartyXLID {
		return imagePlatformSupported() && executableReady(manager.imageExecutable), imageRuntimeVersion
	}
	if m.SpriteSize > 0 {
		return platformSupported() && executableReady(manager.pixelExecutable), "Cove pixel worker 1"
	}
	if m.ID == EmbedID {
		return platformSupported() && executableReady(manager.pixelExecutable) && executableReady(manager.processingExecutable), "ONNX Runtime 1.28.2"
	}
	if len(m.processing) > 0 {
		version := "ONNX Runtime 1.28.2"
		if m.transcriptionEngine == "whisper.cpp" {
			version = "whisper.cpp 1.9.6"
		}
		return platformSupported() && executableReady(manager.processingExecutable), version
	}
	if m.Role == "text_to_image" {
		return imagePlatformSupported() && executableReady(manager.imageExecutable), imageRuntimeVersion
	}
	return manager.RuntimeReady(), RuntimeVersion
}

// A starting point for writing, not an estimate of free memory or performance.
func suggestedWriter(bytes uint64) string {
	switch {
	case bytes >= 16<<30:
		return Qwen35FourBID
	case bytes >= 8<<30:
		return Qwen35TwoBID
	default:
		return Qwen15BID
	}
}

func (manager *Manager) Statuses() []Status {
	writer := suggestedWriter(deviceMemory())
	manager.mu.Lock()
	defer manager.mu.Unlock()
	result := make([]Status, 0, len(Registry))
	for _, m := range Registry {
		ready, version := manager.runtimeFor(m)
		s := Status{Model: m, State: "not_installed", RuntimeReady: ready, RuntimeVersion: version, SuggestedWriter: ready && m.ID == writer}
		if manager.installed(m) {
			s.State = "installed"
			s.Downloaded = m.Bytes
		}
		if job := manager.jobs[m.ID]; job != nil && job.status.State != "installed" {
			s.State = job.status.State
			s.Downloaded = job.status.Downloaded
			s.Error = job.status.Error
		}
		result = append(result, s)
	}
	return result
}
func (manager *Manager) Installed(id string) bool {
	m, err := Lookup(id)
	if err != nil {
		return false
	}
	return manager.installed(m)
}

func (manager *Manager) installed(m Model) bool {
	if len(m.processing) > 0 {
		return manager.bundles.Installed(m.processingBundle())
	}
	if m.Projector != nil {
		return manager.bundles.Installed(m.visionBundle())
	}
	return manager.files.Installed(m.ID, m.SHA256, m.Bytes)
}

// SetDownloadNetwork installs the shared download routing service before use.
func (manager *Manager) SetDownloadNetwork(network *downloadnetwork.Service) {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	manager.network = network
}

func (manager *Manager) Install(id string) error {
	manager.mutations.Lock()
	defer manager.mutations.Unlock()
	m, err := Lookup(id)
	if err != nil {
		return err
	}
	if ready, _ := manager.runtimeFor(m); !ready {
		return errors.New("The required bundled model runtime is unavailable on this Mac.")
	}
	manager.mu.Lock()
	defer manager.mu.Unlock()
	if job := manager.jobs[id]; job != nil && job.status.State == "downloading" {
		return nil
	}
	if manager.installed(m) {
		return nil
	}
	client, cleanup := manager.client, func() {}
	if manager.network != nil {
		client, cleanup, err = manager.network.Client(client)
		if err != nil {
			return err
		}
	}
	timeout := 10 * time.Minute
	if m.ID == PixelPartyXLID {
		timeout = 2 * time.Hour
		downloadClient := *client
		downloadClient.Timeout = timeout
		client = &downloadClient
	}
	ctx, cancel := context.WithTimeout(manager.lifetime, timeout)
	job := &download{cancel: cancel, done: make(chan struct{}), status: Status{Model: m, State: "downloading"}}
	manager.jobs[id] = job
	go func() {
		defer close(job.done)
		defer cancel()
		defer cleanup()
		err := manager.downloadWeights(ctx, m, client, func(n int64) { manager.mu.Lock(); job.status.Downloaded = n; manager.mu.Unlock() })
		manager.mu.Lock()
		defer manager.mu.Unlock()
		job.status.State = "installed"
		if err != nil {
			job.status.State = "failed"
			cause := err
			var remote *url.Error
			if errors.As(err, &remote) {
				cause = remote.Err
			}
			job.status.Error = "Model download failed: " + cause.Error()
			if errors.Is(ctx.Err(), context.Canceled) {
				job.status.State = "not_installed"
				job.status.Error = ""
				job.status.Downloaded = 0
			} else if errors.Is(ctx.Err(), context.DeadlineExceeded) {
				job.status.Error = "Model download timed out. Try again."
			}
		}
	}()
	return nil
}
func (manager *Manager) CancelDownload(ctx context.Context, id string) error {
	manager.mutations.Lock()
	defer manager.mutations.Unlock()
	return manager.cancelDownload(ctx, id)
}
func (manager *Manager) cancelDownload(ctx context.Context, id string) error {
	manager.mu.Lock()
	job := manager.jobs[id]
	if job != nil {
		job.cancel()
	}
	manager.mu.Unlock()
	if job != nil {
		select {
		case <-job.done:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	return nil
}
func (manager *Manager) Remove(ctx context.Context, id string) error {
	manager.mutations.Lock()
	defer manager.mutations.Unlock()
	m, err := Lookup(id)
	if err != nil {
		return err
	}
	if err = manager.cancelDownload(ctx, id); err != nil {
		return err
	}
	if err = manager.acquire(ctx); err != nil {
		return err
	}
	defer manager.release()
	manager.stopWorker(id)
	if len(m.processing) > 0 {
		err = manager.bundles.Remove(m.processingBundle())
	} else if m.Projector != nil {
		err = manager.bundles.Remove(m.visionBundle())
	} else {
		err = manager.files.Remove(id, m.SHA256)
	}
	if err != nil {
		return err
	}
	manager.mu.Lock()
	delete(manager.jobs, id)
	manager.mu.Unlock()
	return nil
}
func (manager *Manager) acquire(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	select {
	case manager.gate <- struct{}{}:
		if err := ctx.Err(); err != nil {
			manager.release()
			return err
		}
		if manager.lifetime.Err() != nil {
			manager.release()
			return errors.New("Local inference has stopped.")
		}
		return nil
	case <-ctx.Done():
		return ctx.Err()
	case <-manager.lifetime.Done():
		return errors.New("Local inference has stopped.")
	}
}
func (manager *Manager) release() { <-manager.gate }
func (manager *Manager) Close() {
	defer manager.client.CloseIdleConnections()
	manager.cancel()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	for _, m := range Registry {
		_ = manager.CancelDownload(ctx, m.ID)
	}
	select {
	case manager.gate <- struct{}{}:
		defer manager.release()
		for id := range manager.workers {
			manager.stopWorker(id)
		}
	case <-ctx.Done():
	}
}

func (manager *Manager) reapIdle() {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-manager.lifetime.Done():
			return
		case <-ticker.C:
			select {
			case manager.gate <- struct{}{}:
				for id, w := range manager.workers {
					if time.Since(w.lastUsed) > 2*time.Minute {
						manager.stopWorker(id)
					}
				}
				manager.release()
			default:
			}
		}
	}
}

type Measurement struct {
	LoadMS            int64 `json:"load_ms"`
	PeakResidentBytes int64 `json:"peak_resident_bytes"`
}

func (manager *Manager) Measurement(id string) Measurement {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	return manager.metrics[id]
}
func (manager *Manager) Unload(ctx context.Context, id string) error {
	if err := manager.acquire(ctx); err != nil {
		return err
	}
	defer manager.release()
	manager.stopWorker(id)
	return nil
}

// Internal workers bypass environment proxy settings and never follow redirects.
func workerClient(socketPath string) *http.Client {
	dialer := &net.Dialer{}
	return &http.Client{Transport: &workerTransport{base: &http.Transport{Proxy: nil, DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return dialer.DialContext(ctx, "unix", socketPath)
	}}}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

// Keep private socket dialing intact when the general Provider adapter
// constructs its ordinary loopback transport.
type workerTransport struct{ base *http.Transport }

func (transport *workerTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	return transport.base.RoundTrip(request)
}
func (transport *workerTransport) CloseIdleConnections() { transport.base.CloseIdleConnections() }
func safeLoopback(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "http" && u.Hostname() == "127.0.0.1"
}
