package api

import (
	"encoding/json"
	"errors"
	"html"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/apprefs"
	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func (s *Server) browserAppRoutes(mux *http.ServeMux, middleware func(http.Handler) http.Handler) {
	session := middleware
	middleware = func(next http.Handler) http.Handler {
		return session(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if s.browserAppsUnavailable {
				writeError(w, http.StatusServiceUnavailable, "apps_unavailable", "Mini Apps could not start. App files have been preserved. Ordinary Chat remains available; restart Cove after correcting the App storage problem.")
				return
			}
			next.ServeHTTP(w, r)
		}))
	}
	mux.Handle("GET /api/browser-apps", middleware(http.HandlerFunc(s.browserApps)))
	mux.Handle("GET /api/browser-apps/status", middleware(http.HandlerFunc(s.browserStatus)))
	mux.Handle("POST /api/browser-apps/updates", middleware(http.HandlerFunc(s.browserUpdates)))
	mux.Handle("GET /api/browser-apps/instances/{copy}/storage", middleware(http.HandlerFunc(s.browserStorage)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/library-note", middleware(http.HandlerFunc(s.browserLibraryNote)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/activity", middleware(http.HandlerFunc(s.browserActivity)))
	mux.Handle("POST /api/browser-apps/import", middleware(http.HandlerFunc(s.browserImport)))
	mux.Handle("GET /api/browser-apps/import/{review}", middleware(http.HandlerFunc(s.browserImportReview)))
	mux.Handle("DELETE /api/browser-apps/import/{review}", middleware(http.HandlerFunc(s.browserDiscardReview)))
	control := localsecurity.RequireControlToken(s.controlToken, s.writeSecurityError)
	mux.Handle("POST /internal/control/browser-app-import", control(http.HandlerFunc(s.stageBrowserImport)))
	mux.Handle("POST /api/browser-apps/install", middleware(http.HandlerFunc(s.browserInstall)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/context", middleware(http.HandlerFunc(s.browserContext)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/web/read", middleware(http.HandlerFunc(s.browserReadWebpage)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/images/{operation}", middleware(http.HandlerFunc(s.browserImage)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/images/pixel-model", middleware(http.HandlerFunc(s.browserPixelModel)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/local-tools/{operation}", middleware(http.HandlerFunc(s.runLocalTool)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/local-processing/{operation}", middleware(http.HandlerFunc(s.browserProcessing)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/speech", middleware(http.HandlerFunc(s.browserSpeech)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/speech/autoplay", middleware(http.HandlerFunc(s.browserSpeechAutoplay)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/open", middleware(http.HandlerFunc(s.browserOpen)))
	mux.Handle("/api/browser-apps/instances/{copy}", middleware(http.HandlerFunc(s.browserCopy)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/database", middleware(http.HandlerFunc(s.browserImportDatabase)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/rpc", middleware(http.HandlerFunc(s.browserRPC)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/actions/{action}", middleware(http.HandlerFunc(s.browserAction)))
	mux.Handle("GET /api/browser-apps/instances/{copy}/tasks", middleware(http.HandlerFunc(s.browserTaskHistory)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/tasks", middleware(http.HandlerFunc(s.browserTaskHistory)))
	mux.Handle("GET /api/browser-apps/instances/{copy}/tasks/{task}", middleware(http.HandlerFunc(s.browserTask)))
	mux.Handle("POST /api/browser-apps/instances/{copy}/tasks/{task}/browser/{step}", middleware(http.HandlerFunc(s.browserVerify)))
	mux.HandleFunc("GET /browser-app-assets/{release}/{resource...}", s.browserResource)
	mux.HandleFunc("GET /browser-app-container/{release}/{entry...}", s.browserContainer)
	mux.HandleFunc("GET /cove-sdk.js", appruntime.ServeSDK)
	mux.HandleFunc("GET /browser-container.js", appruntime.ServeContainerScript)
}

func (s *Server) browserStatus(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	result, err := s.browserAppsRuntime.LibraryStatus(r.Context())
	browserReply(w, result, err)
}

func (s *Server) browserUpdates(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	result, err := s.browserAppsRuntime.Updates(r.Context())
	browserReply(w, result, err)
}

func (s *Server) browserStorage(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	result, err := s.browserAppsRuntime.Store.BrowserStorage(r.PathValue("copy"))
	browserReply(w, result, err)
}

func (s *Server) browserLibraryNote(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	var input appruntime.LibraryNote
	if !appInput(w, r, &input) {
		return
	}
	browserReply(w, struct{}{}, s.browserAppsRuntime.SetLibraryNote(r.PathValue("copy"), input))
}

func (s *Server) browserActivity(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	var input appruntime.Activity
	if !appInput(w, r, &input) {
		return
	}
	browserReply(w, struct{}{}, s.browserAppsRuntime.ReportActivity(r.PathValue("copy"), input))
}

func (s *Server) browserOpen(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	row, err := s.browserAppsRuntime.Store.Instance(r.PathValue("copy"))
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	token, err := s.security.MintLaunchToken()
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	query := url.Values{"token": {token}, "intent": {"apps"}, "instance": {row.ID}}
	browserReply(w, map[string]string{"url": "/launch?" + query.Encode()}, nil)
}
func browserReply(w http.ResponseWriter, value any, err error) {
	if err != nil {
		code := "app_request_failed"
		status := 400
		if errors.Is(err, persistence.ErrAppGeneration) || errors.Is(err, appruntime.ErrReviewChanged) {
			code = "refresh_required"
			status = 409
		}
		writeError(w, status, code, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(value)
}
func (s *Server) browserApps(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		browserReply(w, map[string]any{"enabled": false, "apps": []any{}}, nil)
		return
	}
	rows, err := s.browserAppsRuntime.List()
	// Project the paired extension's input check onto the local inventory.
	// Optional inputs never become manifest declarations or grants.
	type inventoryItem struct {
		appruntime.Installed
		ChromeSetupAvailable bool `json:"chromeSetupAvailable,omitempty"`
	}
	items := make([]inventoryItem, 0, len(rows))
	for _, app := range rows {
		items = append(items, inventoryItem{
			Installed:            app,
			ChromeSetupAvailable: app.Enabled && len(s.browserAppsRuntime.ExtensionInputs(app.ReleaseID, app.Manifest)) > 0,
		})
	}
	browserReply(w, map[string]any{"enabled": true, "apps": items}, err)
}
func (s *Server) browserImport(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		writeError(w, 503, "unavailable", "Browser apps are unavailable")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 34<<20)
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		browserReply(w, nil, err)
		return
	}
	defer r.MultipartForm.RemoveAll()
	var pkg *appruntime.Package
	var err error
	if uploads := r.MultipartForm.File["archive"]; len(uploads) == 1 {
		file, e := uploads[0].Open()
		if e != nil {
			browserReply(w, nil, e)
			return
		}
		raw, e := io.ReadAll(io.LimitReader(file, 33<<20))
		file.Close()
		if e != nil {
			browserReply(w, nil, e)
			return
		}
		pkg, err = appruntime.ReadArchive(raw)
	} else {
		files := map[string][]byte{}
		count, total := 0, 0
		for key, headers := range r.MultipartForm.File {
			if !strings.HasPrefix(key, "file:") {
				err = errors.New("choose an app package or folder")
				break
			}
			name := strings.TrimPrefix(key, "file:")
			if len(headers) != 1 {
				err = errors.New("duplicate app resource")
				break
			}
			count++
			if count > 512 {
				err = errors.New("too many app resources")
				break
			}
			file, e := headers[0].Open()
			if e != nil {
				err = e
				break
			}
			raw, e := io.ReadAll(io.LimitReader(file, int64((32<<20)-total)+1))
			file.Close()
			total += len(raw)
			if e != nil || total > 32<<20 {
				err = errors.New("app package exceeds expanded size limit")
				break
			}
			files[name] = raw
		}
		if err == nil {
			pkg, err = appruntime.FromFiles(files)
		}
	}
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	session, _ := localsecurity.SessionFromRequest(r)
	out, err := s.browserAppsRuntime.Preview(session.ID, pkg)
	browserReply(w, out, err)
}

func (s *Server) browserDiscardReview(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	session, _ := localsecurity.SessionFromRequest(r)
	s.browserAppsRuntime.DiscardPreview(session.ID, r.PathValue("review"))
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) browserInstall(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Preview, Target, Name string
		Grants                []string
		Cloud                 *bool
	}
	if !appInput(w, r, &in) {
		return
	}
	if s.browserAppsRuntime == nil {
		writeError(w, 503, "unavailable", "Browser apps unavailable")
		return
	}
	session, _ := localsecurity.SessionFromRequest(r)
	value, err := s.browserAppsRuntime.Install(r.Context(), session.ID, in.Preview, in.Target, in.Name, in.Grants, in.Cloud)
	browserReply(w, value, err)
}
func (s *Server) browserCopy(w http.ResponseWriter, r *http.Request) {
	srt := s.browserAppsRuntime
	if srt == nil {
		http.NotFound(w, r)
		return
	}
	id := r.PathValue("copy")
	if r.Method == "DELETE" {
		err := srt.Delete(r.Context(), id)
		browserReply(w, map[string]bool{"ok": err == nil}, err)
		return
	}
	row, err := srt.Store.Instance(id)
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	if r.Method == "GET" {
		if r.URL.Query().Get("export") == "package" {
			raw, err := srt.Export(id)
			if err != nil {
				browserReply(w, nil, err)
				return
			}
			w.Header().Set("Content-Type", "application/zip")
			w.Header().Set("Content-Disposition", `attachment; filename="app.coveapp"`)
			w.Header().Set("Cache-Control", "no-store")
			_, _ = w.Write(raw)
			return
		}
		if r.URL.Query().Get("export") == "database" {
			raw, err := srt.Snapshot(r.Context(), id)
			if err != nil {
				browserReply(w, nil, err)
				return
			}
			w.Header().Set("Content-Type", "application/vnd.sqlite3")
			w.Header().Set("Content-Disposition", `attachment; filename="app.sqlite"`)
			w.Header().Set("Cache-Control", "no-store")
			_, _ = w.Write(raw)
			return
		}
		value, err := srt.Describe(row)
		browserReply(w, value, err)
		return
	}
	if r.Method != "POST" {
		w.WriteHeader(405)
		return
	}
	var in struct {
		persistence.BrowserDatabaseVersion
		Operation       string
		Revision        uint64
		Name            string
		Enabled         bool
		Grants          []string
		Cloud           bool
		Provider, Model string
		ModelRoles      []persistence.BrowserModelRole
	}
	if !appInput(w, r, &in) {
		return
	}
	if in.Operation == "recover" {
		srt.LockCopyChange(id)
		defer srt.Store.Changes.Unlock()
		value, err := srt.Store.RecoverUpgrade(r.Context(), id, in.BrowserDatabaseVersion)
		if err == nil && srt.Chat != nil {
			srt.Chat.RevokeBrowserAppSpeech(r.Context(), id)
		}
		browserReply(w, value, err)
		return
	}
	value, err := srt.Configure(id, in.Revision, in.Name, in.Enabled, in.Grants, in.Cloud, in.Provider, in.Model, in.ModelRoles)
	browserReply(w, value, err)
}
func (s *Server) browserRPC(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	var in appruntime.Request
	if !appInput(w, r, &in) {
		return
	}
	session, _ := localsecurity.SessionFromRequest(r)
	value, err := s.browserAppsRuntime.RPC(r.Context(), session.ID, r.PathValue("copy"), in)
	browserReply(w, value, err)
}
func (s *Server) browserAction(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	var in struct {
		Generation   uint64
		ChatRevision *uint64
		Posted       string
		Input        map[string]any
		Result       json.RawMessage
	}
	if !appInput(w, r, &in) {
		return
	}
	copyID := r.PathValue("copy")
	if (in.Posted != "" || in.ChatRevision != nil) && r.PathValue("action") != "chat.edit" {
		browserReply(w, nil, errors.New("only chat.edit accepts a reviewed selection"))
		return
	}
	if in.Posted != "" {
		s.browserAppsRuntime.EndChatDispatch(copyID, in.Posted)
		w.WriteHeader(http.StatusNoContent)
		return
	}
	// A receipt validates the already executed action against its release.
	// A settings change after delivery cannot retract the action.
	app, err := s.browserAppsRuntime.Check(copyID, in.Generation, "")
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	for _, action := range app.Manifest.Actions {
		if action.Name == r.PathValue("action") {
			if in.Result != nil {
				result, err := appruntime.ValidateResult(in.Result, app.Manifest)
				browserReply(w, result, err)
			} else {
				err := appruntime.ValidateInputs(action, in.Input)
				if err == nil && in.ChatRevision != nil {
					id, err := s.browserAppsRuntime.BeginChatDispatch(copyID, in.Generation, *in.ChatRevision)
					browserReply(w, map[string]any{"ok": err == nil, "dispatchId": id, "windowMs": appruntime.ChatDispatchWindow.Milliseconds()}, err)
					return
				}
				browserReply(w, map[string]bool{"ok": err == nil}, err)
			}
			return
		}
	}
	browserReply(w, nil, errors.New("action is not declared by this release"))
}
func (s *Server) browserTask(w http.ResponseWriter, r *http.Request) {
	rt := s.browserAppsRuntime
	if rt == nil {
		http.NotFound(w, r)
		return
	}
	row, err := rt.Store.Instance(r.PathValue("copy"))
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	task, found, err := rt.Chat.ReadAppTask(r.Context(), "browser:"+row.ID, r.PathValue("task"))
	if !found && err == nil {
		err = errors.New("task not found")
	}
	browserReply(w, task, err)
}
func (s *Server) browserVerify(w http.ResponseWriter, r *http.Request) {
	rt := s.browserAppsRuntime
	if rt == nil {
		http.NotFound(w, r)
		return
	}
	session, _ := localsecurity.SessionFromRequest(r)
	id := "browser:" + r.PathValue("copy")
	task, step := r.PathValue("task"), r.PathValue("step")
	var in chat.DebateBrowserResult
	var phase string
	if step == "settle" {
		r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
		if decodeJSON(r, &in) != nil {
			browserReply(w, nil, errors.New("invalid verification settlement"))
			return
		}
	} else {
		var value struct {
			ClaimID string `json:"claim_id"`
			Phase   string `json:"phase,omitempty"`
		}
		if !appInput(w, r, &value) {
			return
		}
		in.ClaimID, phase = value.ClaimID, value.Phase
	}
	var out any
	var err error
	switch step {
	case "claim":
		out, err = rt.Chat.ClaimAppBrowser(id, task, session.ID, in.ClaimID)
	case "progress":
		err = rt.Chat.ProgressAppBrowser(id, task, session.ID, in.ClaimID, phase)
	case "settle":
		err = rt.Chat.SettleAppBrowser(r.Context(), id, task, session.ID, in)
	default:
		err = errors.New("unknown verification step")
	}
	browserReply(w, out, err)
}
func resourceHeaders(w http.ResponseWriter) {
	appruntime.SetIsolationHeaders(w)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
}
func (s *Server) browserResource(w http.ResponseWriter, r *http.Request) {
	s.serveBrowserResource(w, r, "/browser-app-assets/", "")
}

func (s *Server) serveBrowserResource(w http.ResponseWriter, r *http.Request, assetPath, embedOrigin string) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	release, name := r.PathValue("release"), r.PathValue("resource")
	raw, err := s.browserAppsRuntime.Resource(release, name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	resourceHeaders(w)
	origin := "http://" + r.Host
	prefix := origin + assetPath + release + "/"
	stored, err := s.browserAppsRuntime.Store.Release(release)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	scripts := ""
	if stored.HasWasm {
		scripts = "'wasm-unsafe-eval' "
	}
	ancestors := origin
	if embedOrigin != "" {
		ancestors += " " + embedOrigin
	}
	w.Header().Set("Content-Security-Policy", "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' "+scripts+prefix+" "+origin+"/cove-sdk.js; style-src 'unsafe-inline' "+prefix+"; img-src "+prefix+" data:; font-src "+prefix+"; media-src "+prefix+" data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors "+ancestors)
	w.Header().Set("Access-Control-Allow-Origin", "*")
	appruntime.ServeResourceContent(w, r, name, raw)
}
func (s *Server) browserContainer(w http.ResponseWriter, r *http.Request) {
	s.serveBrowserContainer(w, r, "/browser-app-assets/", "")
}

func (s *Server) serveBrowserContainer(w http.ResponseWriter, r *http.Request, assetPath, embedOrigin string) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	release, entry := r.PathValue("release"), r.PathValue("entry")
	stored, err := s.browserAppsRuntime.Store.Release(release)
	var manifest appruntime.Manifest
	if err == nil {
		err = json.Unmarshal(stored.Manifest, &manifest)
	}
	allowed := manifest.Entry == entry && entry != ""
	if manifest.Views != nil && entry != "" {
		allowed = allowed || entry == manifest.Views.Inline || entry == manifest.Views.Panel || entry == manifest.Views.Page
	}
	if err != nil || !allowed {
		http.NotFound(w, r)
		return
	}
	resourceHeaders(w)
	origin := "http://" + r.Host
	prefix := origin + assetPath + release + "/"
	parentOrigin := origin
	if embedOrigin != "" {
		parentOrigin = embedOrigin
	}
	w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-src "+prefix+"; frame-ancestors "+parentOrigin+"; base-uri 'none'; form-action 'none'")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = io.WriteString(w, `<!doctype html><html data-parent-origin="`+html.EscapeString(parentOrigin)+`"><head><title>App</title><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}body{overflow:hidden}</style></head><body><iframe title="App interface" sandbox="allow-scripts" referrerpolicy="no-referrer" src="`+html.EscapeString(assetPath+release+"/"+appruntime.EncodeResourcePath(entry))+`"></iframe><script src="/browser-container.js"></script></body></html>`)
}

func (s *Server) browserTaskHistory(w http.ResponseWriter, r *http.Request) {
	rt := s.browserAppsRuntime
	if rt == nil {
		http.NotFound(w, r)
		return
	}
	copy := r.PathValue("copy")
	if _, err := rt.Store.Instance(copy); err != nil {
		browserReply(w, nil, err)
		return
	}
	id := "browser:" + copy
	if r.Method != "POST" {
		rows, err := rt.Chat.ListRuntimeTasks(r.Context(), id)
		browserReply(w, map[string]any{"tasks": rows}, err)
		return
	}
	var in struct{ Operation, Task string }
	if !appInput(w, r, &in) {
		return
	}
	var err error
	switch in.Operation {
	case "retry":
		err = rt.Chat.RetryAppTaskSave(r.Context(), id, in.Task)
	case "discard":
		err = rt.Chat.DiscardAppTaskResult(r.Context(), id, in.Task)
	default:
		err = errors.New("unknown result recovery operation")
	}
	browserReply(w, map[string]bool{"ok": err == nil}, err)
}

func (s *Server) browserImportDatabase(w http.ResponseWriter, r *http.Request) {
	rt := s.browserAppsRuntime
	if rt == nil {
		http.NotFound(w, r)
		return
	}
	query := r.URL.Query()
	generation, err := strconv.ParseUint(query.Get("generation"), 10, 64)
	expected := persistence.BrowserDatabaseVersion{Generation: generation, ReleaseID: query.Get("releaseId")}
	if err != nil || expected.Generation == 0 || expected.ReleaseID == "" {
		writeError(w, http.StatusBadRequest, "invalid_app_version", "Refresh the app and review the database restore again.")
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 16<<20))
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	copyID := r.PathValue("copy")
	rt.LockCopyChange(copyID)
	defer rt.Store.Changes.Unlock()
	value, err := rt.Store.ImportDatabase(r.Context(), copyID, expected, raw)
	browserReply(w, value, err)
}

// browserContext prepares reference data; it never executes App code or sends data to a provider.
func (s *Server) browserContext(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	var in struct {
		Generation uint64
		Revision   *uint64
		Result     apprefs.Result
	}
	if !appInput(w, r, &in) {
		return
	}
	app, err := s.browserAppsRuntime.Check(r.PathValue("copy"), in.Generation, "chat.attach")
	if err == nil && in.Revision != nil && *in.Revision != app.Revision {
		err = appruntime.ErrReviewChanged
	}
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	guide, err := s.browserAppsRuntime.ReadAssistantGuide(app)
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	in.Result.ReadLegacyThumbnails(app.Manifest.Publisher, app.Manifest.App, app.Manifest.Version)
	ref := apprefs.Reference{Format: "cove.app-context/1", Instance: app.ID, Release: app.ReleaseID, Name: app.Name, Publisher: app.Manifest.Publisher, App: app.Manifest.App, Version: app.Manifest.Version, Description: app.Manifest.Description, Guide: guide, Result: in.Result, CapturedAt: time.Now().UTC().Format(time.RFC3339)}
	if app.Manifest.Assistant != nil {
		ref.Fields = app.Manifest.Assistant.Fields
	}
	browserReply(w, ref, ref.Validate())
}
