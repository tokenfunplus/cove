// coveapp-spike is a developer-only harness. It is not bundled or enabled by the
// Launcher and never opens the user's normal Cove database or secret store.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
	"github.com/tokenfunplus/cove/services/local-service/internal/providerconfig"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "Browser-runtime Spike:", err)
		os.Exit(1)
	}
}

func run() error {
	appDir := flag.String("app-dir", "", "directory containing the experimental manifest")
	dataDir := flag.String("data-dir", os.Getenv("COVE_DATA_DIR"), "explicit, separate preview data directory")
	endpoint := flag.String("model-endpoint", "", "author-selected loopback OpenAI-compatible endpoint")
	modelID := flag.String("model-id", "", "model ID; defaults to the first listed model")
	simulate := flag.Bool("simulate", false, "use explicitly labelled simulated model output")
	noOpen := flag.Bool("no-open", false, "do not open the default browser")
	launchFile := flag.String("launch-file", "", "write a private launch descriptor for local automation")
	flag.Parse()
	if *appDir == "" || *dataDir == "" || flag.NArg() != 0 {
		return errors.New("provide --app-dir and --data-dir (or a temporary COVE_DATA_DIR)")
	}
	if *simulate && *endpoint != "" || !*simulate && *endpoint == "" {
		return errors.New("choose exactly one of --model-endpoint or --simulate")
	}
	appRoot, err := filepath.Abs(*appDir)
	if err != nil {
		return err
	}
	dataRoot, err := filepath.Abs(*dataDir)
	if err != nil {
		return err
	}
	if rel, err := filepath.Rel(appRoot, dataRoot); err == nil && (rel == "." || !strings.HasPrefix(rel, ".."+string(filepath.Separator)) && rel != "..") {
		return errors.New("preview data must be outside the package directory")
	}
	pkg, err := appruntime.LoadDirectory(appRoot)
	if err != nil {
		return err
	}
	if err = prepareDataDirectory(dataRoot); err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	core, err := persistence.OpenSQLite(filepath.Join(dataRoot, "spike-core.sqlite"))
	if err != nil {
		return err
	}
	defer core.Close()
	tasks, err := persistence.OpenAppRuntimeTasks(core, filepath.Join(dataRoot, "spike-tasks.sqlite"))
	if err != nil {
		return err
	}
	defer tasks.CloseTasks()
	database, err := persistence.OpenAppDatabase(filepath.Join(dataRoot, "instance"))
	if err != nil {
		return err
	}
	defer database.Close()
	var transport http.RoundTripper
	destination := "http://127.0.0.1/v1"
	label := "Simulated model (no inference)"
	if *simulate {
		transport = fixtureModel{}
	} else {
		parsed, err := url.Parse(*endpoint)
		if err != nil || parsed.Scheme != "http" && parsed.Scheme != "https" || !net.ParseIP(parsed.Hostname()).IsLoopback() || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" || strings.TrimSuffix(parsed.Path, "/") != "/v1" {
			return errors.New("choose a numeric loopback model endpoint ending in /v1")
		}
		destination = strings.TrimRight(*endpoint, "/")
		label = "Local compatible endpoint: " + destination
		direct := http.DefaultTransport.(*http.Transport).Clone()
		direct.Proxy = nil
		defer direct.CloseIdleConnections()
		transport = direct
	}
	client := &http.Client{Transport: transport, Timeout: 2 * time.Minute}
	setup := providerconfig.NewService(core, credentials.NewMemoryStore(), client)
	profile, err := setup.Configure(ctx, provider.ProfileInput{Kind: provider.KindOpenAICompatible, Name: label, Endpoint: destination, AuthMethod: provider.AuthNone})
	if err != nil {
		return fmt.Errorf("preview model setup: %w", err)
	}
	_, _, models, err := setup.ResolveCatalog(ctx, profile.ID)
	if err != nil || len(models) == 0 {
		return errors.New("preview model catalog unavailable")
	}
	selected := *modelID
	if selected == "" {
		selected = models[0].ID
	}
	found := false
	for _, model := range models {
		found = found || model.ID == selected
	}
	if !found {
		return errors.New("selected model is not in the endpoint catalog")
	}
	label += " / " + selected
	lifecycle := chat.NewServiceWithSettings(tasks, setup, provider.NewHTTPAdapter(client), core)
	defer lifecycle.StopAppTask("", "")
	security := localsecurity.New(nil, nil)
	host := &appruntime.Host{Package: pkg, Database: database, Tasks: tasks, Chat: lifecycle, Security: security, Model: appruntime.ModelConfig{ProfileID: profile.ID, ModelID: selected, Destination: destination, Label: label, Simulated: *simulate}}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer listener.Close()
	server := &http.Server{Handler: host.Handler(), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 32 << 10}
	stopped := make(chan error, 1)
	go func() { stopped <- server.Serve(listener) }()
	defer func() {
		stop, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if server.Shutdown(stop) != nil {
			_ = server.Close()
		}
	}()
	proof, err := security.MintLaunchToken()
	if err != nil {
		return err
	}
	address := "http://" + listener.Addr().String()
	launch := address + "/launch#token=" + url.QueryEscape(proof)
	if *launchFile != "" {
		raw, _ := json.Marshal(map[string]string{"url": launch, "address": address})
		if err = writeLaunchDescriptor(*launchFile, raw); err != nil {
			return err
		}
	}
	if !*noOpen {
		opener := "open"
		if runtime.GOOS != "darwin" {
			opener = "xdg-open"
		}
		if exec.Command(opener, launch).Run() != nil {
			return errors.New("could not open preview browser")
		}
	}
	fmt.Fprintln(os.Stdout, "Developer runtime listening at", address)
	fmt.Fprintln(os.Stdout, "Separate data directory selected. Model:", label)
	select {
	case <-ctx.Done():
		return nil
	case err := <-stopped:
		return err
	}
}

type fixtureModel struct{}

func (fixtureModel) RoundTrip(request *http.Request) (*http.Response, error) {
	var content, body string
	switch {
	case request.Method == "GET" && request.URL.Path == "/v1/models":
		content = "application/json"
		body = `{"data":[{"id":"spike-fixture","object":"model"}]}`
	case request.Method == "POST" && request.URL.Path == "/v1/chat/completions":
		content = "text/event-stream"
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]string{"content": "SIMULATED RESPONSE: Reflect on a fresh beginning, a choice, and a practical next step. This is fixture output, not a real reading."}}}})
		body = "data: " + string(chunk) + "\n\ndata: {\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n"
	default:
		return nil, errors.New("unsupported simulated Provider request")
	}
	if request.Body != nil {
		request.Body.Close()
	}
	return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {content}}, Body: io.NopCloser(strings.NewReader(body)), Request: request}, nil
}

// Require an empty or previously owned directory so an inherited COVE_DATA_DIR
// cannot accidentally open unrelated instance data.
func prepareDataDirectory(directory string) error {
	if err := os.MkdirAll(directory, 0700); err != nil {
		return err
	}
	marker := filepath.Join(directory, "runtime-spike.marker")
	raw, err := os.ReadFile(marker)
	if err == nil {
		if string(raw) != appruntime.Format {
			return errors.New("invalid Spike data marker")
		}
		return nil
	}
	if !os.IsNotExist(err) {
		return err
	}
	entries, err := os.ReadDir(directory)
	if err != nil {
		return err
	}
	if len(entries) != 0 {
		return errors.New("choose an empty preview data directory; existing Cove data is not accepted")
	}
	return os.WriteFile(marker, []byte(appruntime.Format), 0600)
}

// Atomic replacement keeps automation from reading partial JSON and preserves
// private permissions even when the requested output file already exists.
func writeLaunchDescriptor(path string, raw []byte) error {
	file, err := os.CreateTemp(filepath.Dir(path), ".cove-launch-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if _, err = file.Write(raw); err != nil {
		file.Close()
		return err
	}
	if err = file.Close(); err != nil {
		return err
	}
	return os.Rename(file.Name(), path)
}
