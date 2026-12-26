package appruntime

import (
	"bytes"
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

//go:embed assets/*
var assets embed.FS

type ModelConfig struct {
	ProfileID   string
	ModelID     string
	Destination string
	Label       string
	Disabled    bool
	Simulated   bool
}

type Host struct {
	Package         *Package
	Database        *persistence.AppDatabase
	Chat            *chat.Service
	Security        *localsecurity.Manager
	Model           ModelConfig
	changes         sync.Mutex
	packageMu       sync.RWMutex
	sourceDirectory string
	sourceStamp     string
	reloadError     string
}

func (host *Host) headers(w http.ResponseWriter) {
	SetIsolationHeaders(w)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func replyError(w http.ResponseWriter, err error) {
	status := http.StatusBadRequest
	code := "request_failed"
	if errors.Is(err, persistence.ErrAppGeneration) {
		status = http.StatusConflict
		code = "refresh_required"
	}
	writeJSON(w, status, map[string]any{"error": map[string]string{"code": code, "message": err.Error()}})
}

func readBody(w http.ResponseWriter, r *http.Request, target any) error {
	limit := int64(256 << 10)
	if r.URL.Path == "/api/action" {
		limit = 1 << 20
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		return errors.New("request exceeds the preview limit")
	}
	return decodeStrict(raw, target)
}

func (host *Host) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host.headers(w)
		if err := localsecurity.ValidateLoopbackHost(r.Host); err != nil {
			http.Error(w, "invalid host", 403)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			if r.URL.Path == "/api/session" {
				host.session(w, r)
				return
			}
			if r.Method == http.MethodGet {
				if _, err := host.Security.BrowserSession(r); err != nil {
					http.Error(w, "browser session required", 401)
					return
				}
			} else if _, err := host.Security.ValidateBrowserMutation(r); err != nil {
				http.Error(w, "authorized browser mutation required", 403)
				return
			}
			host.api(w, r)
			return
		}
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", 405)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/app-assets/") {
			host.resource(w, r)
			return
		}
		switch r.URL.Path {
		case "/", "/launch":
			origin := "http://" + r.Host
			w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; frame-src "+origin+"/app-assets/"+host.packageSnapshot().ResourceID+"/; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'")
			w.Header().Set("X-Frame-Options", "DENY")
			host.static(w, r, "host.html", false)
		case "/host.js":
			host.static(w, r, "host.js", false)
		case "/host-tools.js":
			host.static(w, r, "host-tools.js", false)
		case "/host.css":
			host.static(w, r, "host.css", false)
		case "/cove-sdk.js":
			host.static(w, r, "cove-sdk.js", true)
		default:
			http.NotFound(w, r)
		}
	})
}

func (host *Host) static(w http.ResponseWriter, r *http.Request, file string, cors bool) {
	raw, err := assets.ReadFile("assets/" + file)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if file == "cove-sdk.js" {
		raw = sdkSource()
	}
	if cors {
		w.Header().Set("Access-Control-Allow-Origin", "*")
	}
	w.Header().Set("Content-Type", mime.TypeByExtension(path.Ext(file)))
	_, _ = w.Write(raw)
}

func (host *Host) resource(w http.ResponseWriter, r *http.Request) {
	pkg := host.packageSnapshot()
	prefix := "/app-assets/" + pkg.ResourceID + "/"
	if !strings.HasPrefix(r.URL.Path, prefix) {
		http.NotFound(w, r)
		return
	}
	name := strings.TrimPrefix(r.URL.Path, prefix)
	if !safeResource(name) {
		http.NotFound(w, r)
		return
	}
	raw, ok := pkg.Files[name]
	if !ok || name == "manifest.json" {
		http.NotFound(w, r)
		return
	}
	origin := "http://" + r.Host
	resource := origin + prefix
	// The response sandbox also applies to top-level HTML/SVG navigation.
	csp := "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' " + resource + " " + origin + "/cove-sdk.js; style-src 'unsafe-inline' " + resource + "; img-src " + resource + " data:; font-src " + resource + "; media-src " + resource + "; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors " + origin
	w.Header().Set("Content-Security-Policy", csp)
	w.Header().Set("Access-Control-Allow-Origin", "*")
	ServeResourceContent(w, r, name, raw)
}

// ServeResourceContent serves packaged media with byte range support so that
// browsers can open or seek audio inside the sandbox.
func ServeResourceContent(w http.ResponseWriter, r *http.Request, name string, raw []byte) {
	extension := path.Ext(name)
	if strings.EqualFold(extension, ".mp3") {
		w.Header().Set("Content-Type", "audio/mpeg")
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(raw))
		return
	}
	w.Header().Set("Content-Type", mime.TypeByExtension(extension))
	_, _ = w.Write(raw)
}

func (host *Host) session(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost || r.Header.Get("Origin") != "http://"+r.Host {
		http.Error(w, "invalid session request", 403)
		return
	}
	var in struct {
		Token string `json:"token"`
	}
	if err := readBody(w, r, &in); err != nil {
		replyError(w, err)
		return
	}
	session, err := host.Security.ConsumeLaunchToken(in.Token)
	if err != nil {
		http.Error(w, "expired preview launch", 401)
		return
	}
	writeJSON(w, 200, map[string]string{"token": session.ID, "csrf": session.CSRFToken})
}

func (host *Host) api(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		switch r.URL.Path {
		case "/api/config":
			host.packageMu.RLock()
			value := map[string]any{"manifest": host.Package.Manifest, "entry": "/app-assets/" + host.Package.ResourceID + "/" + EncodeResourcePath(host.Package.Manifest.Entry), "generation": host.Database.Generation(), "model": host.Model.Label, "simulated": host.Model.Simulated, "disabled": host.Model.Disabled, "reloadError": host.reloadError}
			host.packageMu.RUnlock()
			writeJSON(w, 200, value)
		case "/api/task":
			task, found, err := host.Chat.ReadAppTask(r.Context(), "preview", r.URL.Query().Get("id"))
			if err != nil {
				replyError(w, err)
				return
			}
			if !found {
				http.NotFound(w, r)
				return
			}
			writeJSON(w, 200, task)
		default:
			http.NotFound(w, r)
		}
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", 405)
		return
	}
	if r.URL.Path == "/api/reload" {
		if err := host.reloadSource(true); err != nil {
			replyError(w, err)
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	if r.URL.Path == "/api/action" {
		var in struct {
			Generation uint64          `json:"generation"`
			Name       string          `json:"name"`
			Input      map[string]any  `json:"input,omitempty"`
			Result     json.RawMessage `json:"result,omitempty"`
		}
		if err := readBody(w, r, &in); err != nil {
			replyError(w, err)
			return
		}
		host.changes.Lock()
		defer host.changes.Unlock()
		if in.Generation != host.Database.Generation() {
			replyError(w, persistence.ErrAppGeneration)
			return
		}
		for _, action := range host.packageSnapshot().Manifest.Actions {
			if action.Name != in.Name {
				continue
			}
			if len(in.Result) > 0 {
				value, err := ValidateResult(in.Result, host.packageSnapshot().Manifest)
				if err != nil {
					replyError(w, err)
					return
				}
				writeJSON(w, 200, value)
			} else {
				if err := ValidateInputs(action, in.Input); err != nil {
					replyError(w, err)
					return
				}
				writeJSON(w, 200, map[string]bool{"ok": true})
			}
			return
		}
		replyError(w, errors.New("choose a declared App action"))
		return
	}
	if r.URL.Path == "/api/backup" || r.URL.Path == "/api/restore" {
		host.changes.Lock()
		defer host.changes.Unlock()
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()
		var err error
		if r.URL.Path == "/api/backup" {
			err = host.Database.Backup(ctx)
		} else {
			err = host.Database.Restore(ctx)
		}
		if err != nil {
			replyError(w, err)
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	if r.URL.Path == "/api/cancel" {
		host.Chat.StopAppTask("preview", "")
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	var in struct {
		Generation uint64                          `json:"generation"`
		Method     string                          `json:"method"`
		Media      *persistence.AppMediaRequest    `json:"media,omitempty"`
		Statement  persistence.AppSQLStatement     `json:"statement,omitempty"`
		Statements []persistence.AppSQLStatement   `json:"statements,omitempty"`
		Steps      [][]persistence.AppSQLStatement `json:"steps,omitempty"`
		Prompt     string                          `json:"prompt,omitempty"`
		ID         string                          `json:"id,omitempty"`
	}
	if r.URL.Path != "/api/rpc" {
		http.NotFound(w, r)
		return
	}
	if err := readBody(w, r, &in); err != nil {
		replyError(w, err)
		return
	}
	var value any
	var err error
	if in.Method == "audio.open" || in.Method == "audio.save" {
		replyError(w, errors.New("audio files require an installed app on Mac"))
		return
	}
	if capability, ok := hostToolCapability(in.Method); ok {
		if in.Generation != host.Database.Generation() {
			replyError(w, persistence.ErrAppGeneration)
			return
		}
		allowed := capability == ""
		for _, declared := range host.packageSnapshot().Manifest.Capabilities {
			allowed = allowed || declared == capability
		}
		if !allowed {
			replyError(w, errors.New("declare this host capability in manifest.json before using it"))
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	switch in.Method {
	case "media.usage", "media.get", "media.put", "media.remove":
		value, err = host.Database.Media(r.Context(), in.Generation, in.Method, in.Media, "")
	case "sql.dataVersion":
		value, err = host.Database.DataVersion(r.Context(), in.Generation)
	case "sql.query", "sql.execute":
		value, err = host.Database.SQL(r.Context(), in.Generation, in.Statement, in.Method == "sql.query")
	case "sql.transaction":
		err = host.Database.Transaction(r.Context(), in.Generation, in.Statements)
		value = map[string]bool{"ok": err == nil}
	case "sql.migrate":
		value, err = host.Database.Migrate(r.Context(), in.Generation, in.Steps)
	case "ai.generate", "ai.generateLocal":
		if host.Model.Disabled {
			replyError(w, errors.New("AI is disabled in this preview; restart with --simulate or --model-endpoint, or install in Cove and select a model"))
			return
		}
		allowed := false
		for _, capability := range host.packageSnapshot().Manifest.Capabilities {
			allowed = allowed || capability == "ai.generate"
		}
		if !allowed || len(in.Prompt) == 0 || len(in.Prompt) > 32<<10 || len(in.ID) < 16 || len(in.ID) > 80 {
			err = errors.New("invalid or unauthorized model request")
			break
		}
		frozen, _ := json.Marshal(map[string]any{"prompt": in.Prompt, "model": host.Model.ModelID, "destination": host.Model.Destination})
		fingerprint := sha256.Sum256(frozen)
		value, err = host.Chat.StartAppTask(r.Context(), chat.AppTaskInput{InstanceChanges: &host.changes, Instance: "preview", ID: in.ID, Fingerprint: hex.EncodeToString(fingerprint[:]), Request: string(frozen), Prompt: in.Prompt, ProviderID: host.Model.ProfileID, ModelID: host.Model.ModelID, Destination: host.Model.Destination}, func() error {
			if in.Generation != host.Database.Generation() {
				return persistence.ErrAppGeneration
			}
			return nil
		})
	default:
		err = fmt.Errorf("unsupported preview operation %q", in.Method)
	}
	if err != nil {
		replyError(w, err)
		return
	}
	writeJSON(w, 200, value)
}
