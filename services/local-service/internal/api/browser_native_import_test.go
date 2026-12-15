package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestNativeAppImportBindsReviewToLaunchedSession(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	runtime := appruntime.New(store, nil, nil, nil)
	manifest := appruntime.Manifest{Format: appruntime.Format, Publisher: "test", App: "draft", Name: "Draft", Version: "1.0.0", Entry: "index.html", Capabilities: []string{"chat.attach"}}
	raw, err := json.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	pkg, err := appruntime.FromFiles(map[string][]byte{"manifest.json": raw, "index.html": []byte("<title>Draft</title>")})
	if err != nil {
		t.Fatal(err)
	}
	archive, err := pkg.Archive()
	if err != nil {
		t.Fatal(err)
	}
	const control = "fixture control token"
	const importPath = "/internal/control/browser-app-import"
	server := NewServer(Config{BrowserApps: runtime, ControlToken: control, LaunchToken: "launch-token"})
	other, otherCSRF := launchBrowserSession(t, server)
	handler := server.Handler()
	call := func(method, address, owner, secret string, body []byte) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "http://127.0.0.1:47123"+address, bytes.NewReader(body))
		r.Header.Set("X-Cove-Control-Token", secret)
		r.Header.Set("X-Cove-Session-Token", owner)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	if response := call(http.MethodPost, importPath, other, "", archive); response.Code == http.StatusOK {
		t.Fatal("browser session alone staged a package")
	}
	var handoff struct {
		URL string `json:"url"`
	}
	staged := call(http.MethodPost, importPath, "", control, archive)
	if staged.Code != http.StatusOK || json.Unmarshal(staged.Body.Bytes(), &handoff) != nil || handoff.URL == "" {
		t.Fatalf("could not stage package: %s", staged.Body)
	}
	launched := call(http.MethodGet, handoff.URL, "", "", nil)
	location, err := url.Parse(launched.Header().Get("Location"))
	if err != nil || launched.Code != http.StatusSeeOther || location.Path != "/apps" || location.Query().Get("review") == "" {
		t.Fatalf("native launch lost its review: %d", launched.Code)
	}
	if response := call(http.MethodGet, handoff.URL, "", "", nil); response.Code != http.StatusUnauthorized {
		t.Fatal("native handoff was reusable")
	}
	fragment, err := url.ParseQuery(location.Fragment)
	if err != nil || fragment.Get("cove-session") == "" {
		t.Fatal("native review had no browser session")
	}
	reviewPath := "/api/browser-apps/import/" + location.Query().Get("review")
	if response := call(http.MethodGet, reviewPath, other, "", nil); response.Code == http.StatusOK {
		t.Fatal("unrelated browser session obtained the preview")
	}
	discard := func(owner, csrf string) int {
		req := httptest.NewRequest(http.MethodDelete, "http://127.0.0.1:47123"+reviewPath, nil)
		req.Header.Set("Origin", "http://127.0.0.1:47123")
		req.Header.Set("X-Cove-Session-Token", owner)
		req.Header.Set("X-Cove-CSRF-Token", csrf)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		return w.Code
	}
	owner := fragment.Get("cove-session")
	if discard(owner, "") != http.StatusForbidden {
		t.Fatal("discard did not require CSRF proof")
	}
	if discard(other, otherCSRF) != http.StatusNoContent {
		t.Fatal("discard revealed ownership of a review")
	}
	var preview appruntime.Preview
	review := call(http.MethodGet, reviewPath, fragment.Get("cove-session"), "", nil)
	if review.Code != http.StatusOK || json.Unmarshal(review.Body.Bytes(), &preview) != nil || preview.Manifest.Name != manifest.Name {
		t.Fatalf("native package review unavailable: %s", review.Body)
	}
	if len(store.List()) != 0 {
		t.Fatal("launching a package installed it before review")
	}
	var session struct {
		CSRF string `json:"csrf_token"`
	}
	if err := json.Unmarshal(call(http.MethodGet, "/api/session", owner, "", nil).Body.Bytes(), &session); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if discard(owner, session.CSRF) != http.StatusNoContent {
			t.Fatal("discard was not idempotent")
		}
	}
	if call(http.MethodGet, reviewPath, owner, "", nil).Code == http.StatusOK {
		t.Fatal("discarded preview remained accessible")
	}
}
