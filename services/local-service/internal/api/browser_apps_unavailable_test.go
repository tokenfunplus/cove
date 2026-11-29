package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestUnavailableBrowserAppsKeepChatUsableAndLegacyRetired(t *testing.T) {
	core, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	server := NewServer(Config{Store: core, BrowserAppsUnavailable: true, LaunchToken: "launch-token"})
	if server.apps != nil {
		t.Fatal("retired runtime re-enabled during fallback")
	}
	token, csrf := launchBrowserSession(t, server)
	call := func(method, path, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "http://127.0.0.1:47123"+path, strings.NewReader(body))
		r.Header.Set("X-Cove-Session-Token", token)
		r.Header.Set("X-Cove-CSRF-Token", csrf)
		r.Header.Set("Origin", "http://127.0.0.1:47123")
		w := httptest.NewRecorder()
		server.Handler().ServeHTTP(w, r)
		return w
	}
	for _, request := range []struct{ method, path string }{
		{"GET", "/api/browser-apps"},
		{"POST", "/api/browser-apps/install"},
		{"POST", "/api/browser-apps/instances/copy/rpc"},
	} {
		w := call(request.method, request.path, "{}")
		if w.Code != 503 || !strings.Contains(w.Body.String(), "apps_unavailable") || !strings.Contains(w.Body.String(), "preserved") {
			t.Fatal("App failure was not isolated", w.Code, w.Body)
		}
	}
	if w := call("GET", "/api/session", ""); w.Code != 200 || !strings.Contains(w.Body.String(), `"has_mini_apps":false`) {
		t.Fatal("session failed", w.Code, w.Body)
	}
	if w := call("POST", "/api/conversations", `{"title":"Available chat"}`); w.Code != 201 {
		t.Fatal("Chat creation failed", w.Code, w.Body)
	}
	if w := call("GET", "/api/conversations", ""); w.Code != 200 || !strings.Contains(w.Body.String(), "Available chat") {
		t.Fatal("Chat history failed", w.Code, w.Body)
	}
	if w := call("POST", "/api/mini-apps/packages/install", "{}"); w.Code != 410 {
		t.Fatal("retired mutation enabled", w.Code, w.Body)
	}
	unauthenticated := httptest.NewRecorder()
	server.Handler().ServeHTTP(unauthenticated, httptest.NewRequest("GET", "http://127.0.0.1:47123/api/browser-apps", nil))
	if unauthenticated.Code != http.StatusUnauthorized {
		t.Fatal("availability bypassed authentication", unauthenticated.Code)
	}
}
