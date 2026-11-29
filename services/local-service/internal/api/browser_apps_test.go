package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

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
	manifest := appruntime.Manifest{Format: appruntime.Format, Publisher: "test", App: "notes", Version: "1.0.0", Name: "Notes", Entry: "index.html", Capabilities: []string{"chat.attach"}}
	raw, _ := json.Marshal(manifest)
	pkg, err := appruntime.FromFiles(map[string][]byte{"manifest.json": raw, "index.html": []byte("<title>Notes</title>")})
	if err != nil {
		t.Fatal(err)
	}
	preview, _ := runtime.Preview("owner", pkg)
	app, err := runtime.Install(context.Background(), "owner", preview.ID, "", "Notes", nil)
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
		response := call("POST", "/api/browser-apps/instances/"+app.ID+"/rpc", origin, `{"generation":1,"method":"chat.attach"}`)
		if response.Code != 403 {
			t.Fatalf("bad origin admitted: %d", response.Code)
		}
	}
	denied := call("POST", "/api/browser-apps/instances/"+app.ID+"/rpc", "http://127.0.0.1:47123", `{"generation":1,"method":"chat.attach"}`)
	if denied.Code == 200 {
		t.Fatal("ungranted chat access allowed")
	}
	resource := call("GET", "/browser-app-assets/"+app.ReleaseID+"/index.html", "", "")
	if resource.Code != 200 || !strings.Contains(resource.Header().Get("Content-Security-Policy"), "sandbox allow-scripts;") || !strings.Contains(resource.Header().Get("Content-Security-Policy"), "connect-src 'none'") {
		t.Fatal("app document missing isolation", resource.Code)
	}
	container := call("GET", "/browser-app-container/"+app.ReleaseID+"/index.html", "", "")
	if container.Code != 200 || !strings.Contains(container.Header().Get("Content-Security-Policy"), "frame-src http://127.0.0.1:47123/browser-app-assets/"+app.ReleaseID+"/") || strings.Contains(container.Header().Get("Content-Security-Policy"), "near.ai") {
		t.Fatal("container admits another frame origin")
	}
	guessed := call("GET", "/browser-app-assets/000000000000000000000000000000000000000000000000/index.html", "", "")
	if guessed.Code != http.StatusNotFound {
		t.Fatal("unknown release resource exposed")
	}
}
