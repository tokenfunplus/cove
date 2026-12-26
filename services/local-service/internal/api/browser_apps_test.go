package api

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/tokenfunplus/cove/services/local-service/internal/apprefs"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestBrowserAppChromeSetupInventory(t *testing.T) {
	for _, tc := range []struct {
		name, optional string
		disabled, want bool
	}{
		{"tabs", `["cove.browser-tabs/1"]`, false, true},
		{"table", `["future.input/1","cove.browser-table/1"]`, false, true},
		{"disabled", `["cove.browser-tabs/1"]`, true, false},
		{"unknown", `["cove.browser-tabs/2"]`, false, false},
		{"malformed", `["cove.browser-tabs/1",null]`, false, false},
		{"absent", "", false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store, err := persistence.OpenBrowserApps(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			defer store.Close()
			rt := appruntime.New(store, nil, nil, nil)
			files := map[string][]byte{
				"manifest.json": []byte(`{"format":"cove.browser-app/1","publisher":"example","app":"receiver","name":"Receiver","version":"1.0.0","entry":"index.html"}`),
				"index.html":    []byte("<title>Receiver</title>"),
			}
			if tc.optional != "" {
				files["cove-optional-inputs.json"] = []byte(tc.optional)
			}
			pkg, err := appruntime.FromFiles(files)
			if err != nil {
				t.Fatal(err)
			}
			preview, err := rt.Preview("owner", pkg)
			if err != nil {
				t.Fatal(err)
			}
			app, err := rt.Install(t.Context(), "owner", preview.ID, "", "Receiver", nil, nil)
			if err != nil {
				t.Fatal(err)
			}
			if tc.disabled {
				if _, err := rt.Configure(app.ID, app.Revision, app.Name, false, nil, false, "", "", nil); err != nil {
					t.Fatal(err)
				}
			}
			w := httptest.NewRecorder()
			NewServer(Config{BrowserApps: rt}).browserApps(w, httptest.NewRequest("GET", "/api/browser-apps", nil))
			var result struct {
				Apps []struct {
					appruntime.Installed
					ChromeSetupAvailable bool `json:"chromeSetupAvailable"`
				}
			}
			if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil || len(result.Apps) != 1 {
				t.Fatalf("missing installed copy: %v", err)
			}
			item := result.Apps[0]
			if item.ID != app.ID || item.ChromeSetupAvailable != tc.want || len(item.Manifest.Accepts) != 0 || len(item.Grants) != 0 {
				t.Fatalf("unexpected Chrome setup eligibility or changed declarations for %s", tc.name)
			}
		})
	}
}

func TestBrowserAppProductionBoundaries(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	core, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "core.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	runtime := appruntime.New(store, nil, nil, nil)
	manifest := appruntime.Manifest{Format: appruntime.Format, Publisher: "test", App: "notes", Version: "1.0.0", Name: "Notes", Entry: "index.html", Capabilities: []string{"chat.attach", "camera.capture"}, Assistant: &appruntime.Assistant{Guide: "agent.md"}, Views: &appruntime.Views{Inline: "inline.html"}}
	manifest.Actions = []appruntime.Action{{Name: "chat.edit", Description: "Apply the reviewed edit.", InputSchema: appruntime.InputSchema{
		Type: "object", Properties: map[string]appruntime.InputProperty{"text": {Type: "string"}}, Required: []string{"text"},
	}}}
	raw, _ := json.Marshal(manifest)
	pkg, err := appruntime.FromFiles(map[string][]byte{"manifest.json": raw, "index.html": []byte("<title>Notes</title>"), "agent.md": []byte("A local notebook."), "inline.html": []byte("<title>Saved notes</title>"), "other.html": []byte("<title>Undeclared entry</title>"), "music/theme.mp3": []byte("test audio")})
	if err != nil {
		t.Fatal(err)
	}
	preview, _ := runtime.Preview("owner", pkg)
	app, err := runtime.Install(context.Background(), "owner", preview.ID, "", "Notes", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	server := NewServer(Config{BrowserApps: runtime, Store: core, LaunchToken: "launch-token"})
	token, csrf := launchBrowserSession(t, server)
	handler := server.Handler()
	call := func(method, url, origin string, body string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, "http://127.0.0.1:47123"+url, strings.NewReader(body))
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Cove-Session-Token", token)
		r.Header.Set("X-Cove-CSRF-Token", csrf)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	for _, origin := range []string{"null", "http://127.0.0.1:47124"} {
		for _, path := range []string{"/api/browser-apps/updates", "/api/browser-apps/instances/" + app.ID + "/library-note", "/api/browser-apps/instances/" + app.ID + "/activity"} {
			if response := call("POST", path, origin, "{}"); response.Code != 403 {
				t.Fatalf("bad library origin admitted: %d", response.Code)
			}
		}
		response := call("POST", "/api/browser-apps/instances/"+app.ID+"/rpc", origin, `{"generation":1,"method":"chat.attach"}`)
		if response.Code != 403 {
			t.Fatalf("bad origin admitted: %d", response.Code)
		}
	}
	const host = "http://127.0.0.1:47123"
	prefix := "/api/browser-apps/instances/" + app.ID
	if w := call("POST", prefix+"/database", host, ""); w.Code != http.StatusBadRequest {
		t.Fatalf("database restore without a version: %d", w.Code)
	}
	snapshot, err := runtime.Snapshot(t.Context(), app.ID)
	if err != nil {
		t.Fatal(err)
	}
	if w := call("POST", prefix+"/database?generation=2&releaseId="+app.ReleaseID, host, string(snapshot)); w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), "refresh_required") {
		t.Fatalf("stale database restore: %d %s", w.Code, w.Body)
	}
	if w := call("POST", prefix, host, `{"operation":"recover","generation":2,"releaseId":"`+app.ReleaseID+`"}`); w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), "refresh_required") {
		t.Fatalf("stale version recovery: %d %s", w.Code, w.Body)
	}
	for _, invalid := range []string{`{"generation":1,"revision":2,"text":"Stale"}`, `{"generation":2,"revision":1,"text":"Stale"}`, `{"generation":1,"revision":1,"text":"Line\nBreak"}`} {
		if w := call("POST", prefix+"/library-note", host, invalid); w.Code < 400 {
			t.Fatal("bad library note accepted")
		}
	}
	if w := call("POST", prefix+"/library-note", host, `{"generation":1,"revision":1,"text":"One draft"}`); w.Code != 200 {
		t.Fatalf("note rejected %d", w.Code)
	}
	if w := call("GET", "/api/browser-apps/status", host, ""); !strings.Contains(w.Body.String(), "One draft") {
		t.Fatal("missing note")
	}
	if w := call("GET", "/api/browser-apps", host, ""); strings.Contains(w.Body.String(), "One draft") {
		t.Fatal("note exposed outside host library")
	}
	if w := call("POST", prefix+"/activity", host, `{"frame":"win","generation":1,"state":"ready"}`); w.Code != 200 {
		t.Fatalf("frame lease rejected: %d", w.Code)
	}
	for path, field := range map[string]string{"/api/browser-apps/status": `"running":true`, prefix + "/storage": `"package":`} {
		w := call("GET", path, host, "")
		if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || !strings.Contains(w.Body.String(), field) {
			t.Fatalf("missing library information for %s: %d", path, w.Code)
		}
	}
	denied := call("POST", "/api/browser-apps/instances/"+app.ID+"/rpc", "http://127.0.0.1:47123", `{"generation":1,"method":"chat.attach"}`)
	if denied.Code != 400 || !strings.Contains(denied.Body.String(), "allow chat.attach") {
		t.Fatal("missing grant was not rejected by RPC", denied.Code, denied.Body)
	}
	if contextDenied := call("POST", "/api/browser-apps/instances/"+app.ID+"/context", "http://127.0.0.1:47123", `{"generation":1,"result":{"text":"Selected record"}}`); contextDenied.Code != 400 {
		t.Fatal("context without chat.attach grant admitted")
	}
	edit := func(revision uint64) *httptest.ResponseRecorder {
		data, _ := json.Marshal(map[string]any{"generation": app.Generation, "chatRevision": revision, "input": map[string]string{"text": "add a chapter"}})
		return call("POST", prefix+"/actions/chat.edit", host, string(data))
	}
	if edit(app.Revision).Code != http.StatusBadRequest {
		t.Fatal("reviewed edit without chat.attach was admitted")
	}
	if w := call("POST", prefix+"/actions/chat.edit", host, "{\"generation\":1,\"input\":{\"text\":\"add a chapter\"}}"); w.Code != http.StatusOK {
		t.Fatal("ordinary manual action incorrectly required chat.attach")
	}
	review, err := runtime.Preview(token, pkg)
	if err != nil {
		t.Fatal(err)
	}
	updated, err := runtime.Configure(app.ID, app.Revision, "Notes", true, manifest.Capabilities, false, "", "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if edit(app.Revision).Code != http.StatusConflict {
		t.Fatal("reviewed edit ignored settings revision")
	}
	accepted := edit(updated.Revision)
	var dispatch struct {
		DispatchID string
		WindowMS   int64
	}
	if accepted.Code != http.StatusOK || json.Unmarshal(accepted.Body.Bytes(), &dispatch) != nil || dispatch.DispatchID == "" || dispatch.WindowMS <= 0 {
		t.Fatal("reviewed edit did not reserve delivery")
	}
	// Even a stale restore must queue behind the reviewed handoff. Use a
	// stale generation so that the restore leaves this copy unchanged.
	restore := make(chan int, 1)
	go func() {
		restore <- call("POST", prefix+"/database?generation=2&releaseId="+app.ReleaseID, host, string(snapshot)).Code
	}()
	select {
	case code := <-restore:
		t.Fatalf("database restore bypassed dispatch: %d", code)
	case <-time.After(50 * time.Millisecond):
	}
	ack, _ := json.Marshal(map[string]string{"posted": dispatch.DispatchID})
	if call("POST", prefix+"/actions/chat.edit", host, string(ack)).Code != http.StatusNoContent {
		t.Fatal("delivery acknowledgement failed")
	}
	select {
	case code := <-restore:
		if code != http.StatusConflict {
			t.Fatalf("stale restore after dispatch: %d", code)
		}
	case <-time.After(time.Second):
		t.Fatal("database restore still waiting after dispatch acknowledgement")
	}
	before := updated.Revision
	updated, err = runtime.Configure(app.ID, before, "Notebook", true, manifest.Capabilities, false, "", "", nil)
	if err != nil || updated.Revision == before {
		t.Fatalf("settings change after delivery failed: %v", err)
	}
	receipt, _ := json.Marshal(map[string]any{"generation": app.Generation, "chatRevision": before, "result": map[string]string{"text": "Saved"}})
	if call("POST", prefix+"/actions/chat.edit", host, string(receipt)).Code != http.StatusOK {
		t.Fatal("settings changed after delivery prevented the receipt")
	}
	if w := call("POST", prefix+"/context", host, "{\"generation\":1,\"revision\":0,\"result\":{\"text\":\"List\"}}"); w.Code != http.StatusConflict {
		t.Fatal("stale Chat context accepted")
	}
	// Only admission crosses HTTP. The trusted browser retains options and photos.
	admission := map[string]any{"method": "camera.capture", "generation": updated.Generation, "revision": updated.Revision}
	capture, _ := json.Marshal(admission)
	if w := call("POST", prefix+"/rpc", host, string(capture)); w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"ok":true}` {
		t.Fatalf("unexpected camera admission response: %d", w.Code)
	}
	for _, field := range []string{"count", "cues", "photos", "dataUrl"} {
		admission[field] = nil
		payload, _ := json.Marshal(admission)
		if w := call("POST", prefix+"/rpc", host, string(payload)); w.Code != http.StatusBadRequest {
			t.Fatalf("camera admission accepted browser-only field %q", field)
		}
		delete(admission, field)
	}
	body := `{"preview":"` + review.ID + `","target":"` + app.ID + `","name":"Notes","grants":[],"cloud":false}`
	if stale := call("POST", "/api/browser-apps/install", host, body); stale.Code != http.StatusConflict || responseErrorCode(t, stale) != "refresh_required" {
		t.Fatalf("stale update review status = %d", stale.Code)
	}
	if allowed := call("POST", "/api/browser-apps/instances/"+app.ID+"/rpc", "http://127.0.0.1:47123", `{"generation":1,"method":"chat.attach"}`); allowed.Code != 200 {
		t.Fatal("granted RPC failed", allowed.Code, allowed.Body)
	}
	contextPath := "/api/browser-apps/instances/" + app.ID + "/context"
	contextResponse := call("POST", contextPath, "http://127.0.0.1:47123", `{"generation":1,"result":{"text":"Selected record"}}`)
	if contextResponse.Code != 200 || !strings.Contains(contextResponse.Body.String(), `"format":"cove.app-context/1"`) || !strings.Contains(contextResponse.Body.String(), app.ReleaseID) {
		t.Fatal("App context preparation failed", contextResponse.Code, contextResponse.Body)
	}
	staleContext := call("POST", contextPath, "http://127.0.0.1:47123", `{"generation":0,"result":{"text":"Selected record"}}`)
	if staleContext.Code != 409 {
		t.Fatal("stale App context admitted", staleContext.Code)
	}
	if nullContext := call("POST", contextPath, "null", `{"generation":1,"result":{"text":"Selected record"}}`); nullContext.Code != 403 {
		t.Fatal("opaque App called context API directly")
	}
	for _, entry := range []string{"index.html", "inline.html"} {
		response := call("GET", "/browser-app-container/"+app.ReleaseID+"/"+entry, "", "")
		if response.Code != 200 || !strings.Contains(response.Body.String(), "/"+entry) || !strings.Contains(response.Header().Get("Content-Security-Policy"), "frame-src") {
			t.Fatal("declared app entry unavailable", entry, response.Code)
		}
	}
	if response := call("GET", "/browser-app-container/"+app.ReleaseID+"/other.html", "", ""); response.Code != 404 {
		t.Fatal("undeclared app entry admitted", response.Code)
	}
	sessionResponse := call("GET", "/api/session", "", "")
	if !strings.Contains(sessionResponse.Body.String(), `"has_mini_apps":true`) {
		t.Fatal("browser inventory flag was lost", sessionResponse.Body)
	}
	openPath := "/api/browser-apps/instances/" + app.ID + "/open"
	if response := call("POST", openPath, "null", ""); response.Code != 403 {
		t.Fatal("opaque origin obtained an app handoff")
	}
	noProof := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:47123"+openPath, nil)
	noProof.Header.Set("X-Cove-Session-Token", token)
	noProof.Header.Set("Origin", "http://127.0.0.1:47123")
	noProofResult := httptest.NewRecorder()
	handler.ServeHTTP(noProofResult, noProof)
	if noProofResult.Code != 403 {
		t.Fatal("app handoff did not require CSRF proof")
	}
	opened := call("POST", openPath, "http://127.0.0.1:47123", "")
	var handoff struct {
		URL string `json:"url"`
	}
	if opened.Code != 200 || json.Unmarshal(opened.Body.Bytes(), &handoff) != nil {
		t.Fatal("could not create app handoff")
	}
	location, err := url.Parse(handoff.URL)
	if err != nil || location.IsAbs() || location.Path != "/launch" {
		t.Fatal("app handoff must target the local launcher")
	}
	launched := call("GET", handoff.URL, "", "")
	destination, err := url.Parse(launched.Header().Get("Location"))
	if err != nil || launched.Code != 303 || destination.Path != "/apps/"+app.ID {
		t.Fatal("app handoff lost its instance address")
	}
	proof, _ := url.ParseQuery(destination.Fragment)
	if proof.Get("cove-session") == "" || proof.Get("cove-session") == token {
		t.Fatal("new tab did not receive an independent session")
	}
	if reused := call("GET", handoff.URL, "", ""); reused.Code != 401 {
		t.Fatal("app launch token could be reused")
	}
	if head := call("HEAD", "/api/mini-apps/instances", "", ""); head.Code != 405 || head.Header().Get("Allow") != "GET" {
		t.Fatal("retired HEAD bypassed method guard", head.Code)
	}
	resource := call("GET", "/browser-app-assets/"+app.ReleaseID+"/index.html", "", "")
	if !strings.Contains(resource.Header().Get("Permissions-Policy"), "camera=()") {
		t.Fatal("camera grant enabled direct camera access in the App frame")
	}
	if resource.Code != 200 || !strings.Contains(resource.Header().Get("Content-Security-Policy"), "sandbox allow-scripts;") || !strings.Contains(resource.Header().Get("Content-Security-Policy"), "connect-src 'none'") {
		t.Fatal("app document missing isolation", resource.Code)
	}
	audioRequest := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:47123/browser-app-assets/"+app.ReleaseID+"/music/theme.mp3", nil)
	audioRequest.Header.Set("Origin", "null")
	audioRequest.Header.Set("Range", "bytes=0-3")
	audio := httptest.NewRecorder()
	handler.ServeHTTP(audio, audioRequest)
	if audio.Code != http.StatusPartialContent || audio.Header().Get("Content-Type") != "audio/mpeg" ||
		audio.Header().Get("Content-Range") != "bytes 0-3/10" || audio.Header().Get("Access-Control-Allow-Origin") != "*" ||
		audio.Body.String() != "test" {
		t.Fatalf("packaged audio range failed: %d %v %q", audio.Code, audio.Header(), audio.Body.String())
	}
	container := call("GET", "/browser-app-container/"+app.ReleaseID+"/index.html", "", "")
	if container.Code != 200 || !strings.Contains(container.Header().Get("Content-Security-Policy"), "frame-src http://127.0.0.1:47123/browser-app-assets/"+app.ReleaseID+"/") || strings.Contains(container.Header().Get("Content-Security-Policy"), "near.ai") {
		t.Fatal("container admits another frame origin")
	}
	code, err := server.extensionAccess.IssueCode()
	if err != nil {
		t.Fatal(err)
	}
	grant, err := server.extensionAccess.Redeem(code, func() (string, error) { return "chrome-conversation", nil })
	if err != nil {
		t.Fatal(err)
	}
	for _, surface := range []struct{ origin, prefix string }{
		{extensionOrigin, extensionAppContainer},
		{storeExtensionOrigin, storeExtensionAppContainer},
	} {
		path := surface.prefix + app.ReleaseID + "/index.html"
		request := httptest.NewRequest("POST", "http://127.0.0.1:47123"+extensionPrefix+"apps/"+app.ID+"/open", nil)
		request.Header.Set("Origin", surface.origin)
		request.Header.Set("Authorization", "Bearer "+grant)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		var opened struct{ Path string }
		if response.Code != http.StatusCreated || json.Unmarshal(response.Body.Bytes(), &opened) != nil || opened.Path != path {
			t.Fatalf("Chrome App open did not return its container for %s: %d, path %q", surface.origin, response.Code, opened.Path)
		}
		doc := call("GET", path, "", "")
		if doc.Code != http.StatusOK || !strings.Contains(doc.Header().Get("Content-Security-Policy"), "frame-ancestors "+surface.origin+";") ||
			!strings.Contains(doc.Body.String(), `data-parent-origin="`+surface.origin+`"`) {
			t.Fatalf("Chrome App container did not pin its parent for %s", surface.origin)
		}
	}
	chromeResource := call("GET", extensionAppAssets+app.ReleaseID+"/index.html", "", "")
	if chromeResource.Code != http.StatusOK || !strings.Contains(chromeResource.Header().Get("Content-Security-Policy"),
		"frame-ancestors http://127.0.0.1:47123 "+extensionOrigin+" "+storeExtensionOrigin) {
		t.Fatal("Chrome App assets do not admit both extension ancestors")
	}
	guessed := call("GET", "/browser-app-assets/000000000000000000000000000000000000000000000000/index.html", "", "")
	if guessed.Code != http.StatusNotFound {
		t.Fatal("unknown release resource exposed")
	}
	directory, err := store.ReleaseDirectory(app.ReleaseID)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(filepath.Join(directory, "agent.md")); err != nil {
		t.Fatal(err)
	}
	missingGuide := call("POST", contextPath, "http://127.0.0.1:47123", `{"generation":1,"result":{"text":"Selected record"}}`)
	if missingGuide.Code != 400 || !strings.Contains(missingGuide.Body.String(), "guide is unavailable") {
		t.Fatal("context preparation silently omitted a declared guide", missingGuide.Code, missingGuide.Body)
	}
	if inventory := call("GET", "/api/browser-apps", "", ""); inventory.Code != 200 {
		t.Fatal("missing guide blocked inventory", inventory.Code, inventory.Body)
	}
	for range 2 {
		response := call("DELETE", "/api/browser-apps/instances/"+app.ID, "http://127.0.0.1:47123", "")
		if response.Code != 200 {
			t.Fatal("deletion retry did not reach cleanup", response.Code, response.Body)
		}
	}
}

type blockedAppDownload struct {
	header  http.Header
	writing chan struct{}
	release chan struct{}
}

func (w *blockedAppDownload) Header() http.Header { return w.header }
func (w *blockedAppDownload) WriteHeader(int)     {}
func (w *blockedAppDownload) Write(raw []byte) (int, error) {
	close(w.writing)
	<-w.release
	return len(raw), nil
}
func TestAppDatabaseDownloadDoesNotHoldLifecycleLock(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	runtime := appruntime.New(store, nil, nil, nil)
	manifest, _ := json.Marshal(appruntime.Manifest{Format: appruntime.Format, Publisher: "test", App: "notes", Name: "Notes", Version: "1.0.0", Entry: "index.html"})
	pkg, err := appruntime.FromFiles(map[string][]byte{"manifest.json": manifest, "index.html": []byte("Notes")})
	if err != nil {
		t.Fatal(err)
	}
	preview, _ := runtime.Preview("owner", pkg)
	app, err := runtime.Install(t.Context(), "owner", preview.ID, "", "Notes", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{browserAppsRuntime: runtime}
	request := httptest.NewRequest("GET", "http://127.0.0.1/?export=database", nil)
	request.SetPathValue("copy", app.ID)
	writer := &blockedAppDownload{header: http.Header{}, writing: make(chan struct{}), release: make(chan struct{})}
	done := make(chan struct{})
	go func() { defer close(done); server.browserCopy(writer, request) }()
	defer func() { close(writer.release); <-done }()
	select {
	case <-writer.writing:
	case <-time.After(3 * time.Second):
		t.Fatal("download did not start")
	}
	if !store.Changes.TryLock() {
		t.Fatal("slow download holds the lifecycle lock")
	}
	store.Changes.Unlock()
}

func TestBrowserEntryEscapingAndPrivateExports(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	core, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "core.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	runtime := appruntime.New(store, nil, nil, nil)
	manifest, _ := json.Marshal(appruntime.Manifest{Format: appruntime.Format, Publisher: "test", App: "escaped", Name: "Escaped", Version: "1.0.0", Entry: "ui%20.html", Icon: "assets/icon%20.svg"})
	pkg, err := appruntime.FromFiles(map[string][]byte{"manifest.json": manifest, "ui%20.html": []byte("<title>Escaped</title>"), "assets/icon%20.svg": []byte(`<svg xmlns="http://www.w3.org/2000/svg"><title>Literal percent icon</title></svg>`)})
	if err != nil {
		t.Fatal(err)
	}
	preview, _ := runtime.Preview("owner", pkg)
	app, err := runtime.Install(t.Context(), "owner", preview.ID, "", "Escaped", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	server := NewServer(Config{BrowserApps: runtime, Store: core, LaunchToken: "launch-token"})
	token, _ := launchBrowserSession(t, server)
	call := func(url string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "http://127.0.0.1:47123"+url, nil)
		req.Header.Set("X-Cove-Session-Token", token)
		w := httptest.NewRecorder()
		server.Handler().ServeHTTP(w, req)
		return w
	}
	container := call("/browser-app-container/" + app.ReleaseID + "/ui%2520.html")
	if container.Code != 200 || !strings.Contains(container.Body.String(), "/ui%2520.html") {
		t.Fatal("literal percent entry did not open", container.Code, container.Body)
	}
	if asset := call("/browser-app-assets/" + app.ReleaseID + "/ui%2520.html"); asset.Code != 200 {
		t.Fatal("encoded asset not served", asset.Code)
	}
	if icon := call("/browser-app-assets/" + app.ReleaseID + "/assets/icon%2520.svg"); icon.Code != 200 || !strings.Contains(icon.Body.String(), "Literal percent icon") {
		t.Fatal("literal percent icon not served", icon.Code)
	}
	for _, kind := range []string{"package", "database"} {
		w := call("/api/browser-apps/instances/" + app.ID + "?export=" + kind)
		if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("private export can be cached", kind, w.Code, w.Header())
		}
	}
}
func TestBrowserTaskHistoryHEADCannotDiscard(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	core, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "core.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	tasks, err := persistence.OpenAppRuntimeTasks(core, filepath.Join(t.TempDir(), "tasks.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer tasks.CloseTasks()
	runtime := appruntime.New(store, tasks, chat.NewService(tasks, nil, nil), nil)
	manifest, _ := json.Marshal(appruntime.Manifest{Format: appruntime.Format, Publisher: "test", App: "notes", Name: "Notes", Version: "1.0.0", Entry: "index.html"})
	pkg, err := appruntime.FromFiles(map[string][]byte{"manifest.json": manifest, "index.html": []byte("Notes")})
	if err != nil {
		t.Fatal(err)
	}
	preview, _ := runtime.Preview("owner", pkg)
	app, err := runtime.Install(t.Context(), "owner", preview.ID, "", "Notes", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	owner := "browser:" + app.ID
	if err := tasks.BeginBrowserAppTask(t.Context(), owner, "pending", "frozen", "{}", persistence.ProviderSnapshot{ProviderID: "test"}); err != nil {
		t.Fatal(err)
	}
	if err := tasks.StageRuntimeSettlement(t.Context(), persistence.RuntimeSettlement{Instance: owner, ID: "pending", Fingerprint: "frozen", State: "completed", Result: "retained"}); err != nil {
		t.Fatal(err)
	}
	server := NewServer(Config{BrowserApps: runtime, Store: core, LaunchToken: "launch-token"})
	token, _ := launchBrowserSession(t, server)
	req := httptest.NewRequest("HEAD", "http://127.0.0.1:47123/api/browser-apps/instances/"+app.ID+"/tasks", strings.NewReader(`{"Operation":"discard","Task":"pending"}`))
	req.Header.Set("X-Cove-Session-Token", token)
	response := httptest.NewRecorder()
	server.Handler().ServeHTTP(response, req)
	if response.Code != 200 {
		t.Fatal("HEAD read rejected", response.Code)
	}
	task, found, err := tasks.FindAppTask(t.Context(), owner, "pending")
	if err != nil || !found || !task.PendingSave || task.Result != "retained" {
		t.Fatal("HEAD mutated retained work", task, err)
	}
}

func TestAppInputFitsMaximumVisualActionAndContextEnvelopes(t *testing.T) {
	for _, textLimit := range []int{64 << 10, 16 << 10} {
		result := json.RawMessage(`{"text":"` + strings.Repeat("a", apprefs.MaxVisualURLs+textLimit-len(`{"text":""}`)) + `"}`)
		body, err := json.Marshal(map[string]any{"generation": uint64(1), "result": result})
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(http.MethodPost, "/", bytes.NewReader(body))
		var input struct {
			Generation uint64
			Result     json.RawMessage
		}
		if !appInput(httptest.NewRecorder(), r, &input) || !bytes.Equal(result, input.Result) {
			t.Fatal("maximum-size result plus its wrapper must reach semantic validation")
		}
	}
}
