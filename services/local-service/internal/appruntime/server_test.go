package appruntime

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func testPackage(t *testing.T) *Package {
	t.Helper()
	directory := t.TempDir()
	manifest := `{"format":"cove.browser-app/1","publisher":"tests","app":"counter","name":"Counter","version":"0.1.0","entry":"index.html","capabilities":[]}`
	if err := os.WriteFile(filepath.Join(directory, "manifest.json"), []byte(manifest), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(directory, "index.html"), []byte(`<html><script src="/cove-sdk.js"></script></html>`), 0600); err != nil {
		t.Fatal(err)
	}
	pkg, err := LoadDirectory(directory)
	if err != nil {
		t.Fatal(err)
	}
	return pkg
}

func TestRuntimeDocumentHeadersAndAuthentication(t *testing.T) {
	pkg := testPackage(t)
	db, err := persistence.OpenAppDatabase(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	security := localsecurity.New(nil, nil)
	security.RegisterLaunchToken("test-launch")
	session, err := security.ConsumeLaunchToken("test-launch")
	if err != nil {
		t.Fatal(err)
	}
	host := &Host{Package: pkg, Database: db, Security: security}
	handler := host.Handler()
	invoke := func(method, path, origin, body string, authorized bool) *httptest.ResponseRecorder {
		request := httptest.NewRequest(method, "http://127.0.0.1:4000"+path, strings.NewReader(body))
		if origin != "" {
			request.Header.Set("Origin", origin)
		}
		if authorized {
			request.Header.Set(localsecurity.SessionHeader, session.ID)
			request.Header.Set("X-Cove-CSRF-Token", session.CSRFToken)
		}
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		return response
	}
	resource := "/app-assets/" + pkg.ResourceID + "/index.html"
	response := invoke("GET", resource, "", "", false)
	csp := response.Header().Get("Content-Security-Policy")
	if response.Code != 200 || !strings.Contains(csp, "sandbox allow-scripts;") || strings.Contains(csp, "allow-same-origin") || !strings.Contains(csp, "connect-src 'none'") {
		t.Fatalf("unsafe document headers: %d %s", response.Code, csp)
	}
	if response.Header().Get("Access-Control-Allow-Origin") != "*" || response.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("package CORS/cache headers missing")
	}
	if invoke("GET", "/app-assets/not-the-private-release/index.html", "", "", false).Code != 404 {
		t.Fatal("resource path escaped its release")
	}
	if invoke("GET", "/api/config", "", "", false).Code != 401 {
		t.Fatal("unauthorized API read allowed")
	}
	body := `{"generation":1,"method":"sql.query","statement":{"sql":"SELECT 1 AS value"}}`
	if invoke("POST", "/api/rpc", "null", body, true).Code != 403 {
		t.Fatal("opaque-origin API mutation allowed")
	}
	if got := invoke("POST", "/api/rpc", "http://127.0.0.1:4000", body, true); got.Code != 200 {
		t.Fatalf("authorized SQL failed: %s", got.Body)
	}
	forged := `{"generation":1,"method":"sql.query","instance":"another","statement":{"sql":"SELECT 1"}}`
	if invoke("POST", "/api/rpc", "http://127.0.0.1:4000", forged, true).Code != 400 {
		t.Fatal("App-selected instance field accepted")
	}
	if _, err := db.Migrate(context.Background(), 1, nil); err != nil {
		t.Fatal(err)
	}
}

func TestRuntimePackageRejectsSymlinksAndMissingEntry(t *testing.T) {
	root := t.TempDir()
	if err := os.Symlink(t.TempDir(), filepath.Join(root, "outside")); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadDirectory(root); err == nil {
		t.Fatal("symlink package accepted")
	}
	pkg := testPackage(t)
	missing := t.TempDir()
	manifest := pkg.Manifest
	manifest.Entry = "missing.html"
	encoded, err := json.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(missing, "manifest.json"), encoded, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = LoadDirectory(missing); err == nil {
		t.Fatal("missing entry accepted")
	}
	for _, name := range []string{"../escape", "a/../../escape", "/absolute", "a\\escape", ".hidden", "a/.hidden", "a?query", "a#fragment"} {
		if safeResource(name) {
			t.Errorf("unsafe path %q", name)
		}
	}
	if safeResource("assets/card.svg") != true || len(pkg.ResourceID) < 32 {
		t.Fatal("safe path or opaque release failed")
	}
}
