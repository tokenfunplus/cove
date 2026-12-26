package appruntime

import (
	"context"
	"encoding/json"
	"net/http"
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
	if err := os.WriteFile(filepath.Join(directory, "theme.mp3"), []byte("test audio"), 0600); err != nil {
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
	if response.Header().Get("X-DNS-Prefetch-Control") != "off" || !strings.Contains(response.Header().Get("Permissions-Policy"), "camera=()") {
		t.Fatal("missing browser feature restrictions")
	}
	csp := response.Header().Get("Content-Security-Policy")
	if response.Code != 200 || !strings.Contains(csp, "sandbox allow-scripts;") || strings.Contains(csp, "allow-same-origin") || !strings.Contains(csp, "connect-src 'none'") {
		t.Fatalf("unsafe document headers: %d %s", response.Code, csp)
	}
	if response.Header().Get("Access-Control-Allow-Origin") != "*" || response.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("package CORS/cache headers missing")
	}
	audioRequest := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:4000/app-assets/"+pkg.ResourceID+"/theme.mp3", nil)
	audioRequest.Header.Set("Range", "bytes=5-9")
	audio := httptest.NewRecorder()
	handler.ServeHTTP(audio, audioRequest)
	if audio.Code != http.StatusPartialContent || audio.Header().Get("Content-Type") != "audio/mpeg" ||
		audio.Header().Get("Content-Range") != "bytes 5-9/10" || audio.Body.String() != "audio" {
		t.Fatalf("preview audio range failed: %d %v %q", audio.Code, audio.Header(), audio.Body.String())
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
	pkg.Manifest.Capabilities = []string{"audio.open", "files.save"}
	for _, method := range []string{"audio.open", "audio.save"} {
		body := `{"generation":1,"method":"` + method + `"}`
		if got := invoke("POST", "/api/rpc", "http://127.0.0.1:4000", body, true); got.Code != 400 {
			t.Fatalf("developer preview admitted %s: %d", method, got.Code)
		}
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
	valid := testPackage(t)
	for name, raw := range valid.Files {
		if err := os.WriteFile(filepath.Join(root, name), raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := LoadDirectory(root); err != nil {
		t.Fatal(err)
	}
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

func TestPreviewSourceReloadRetainsDataAndFencesOldPage(t *testing.T) {
	root := t.TempDir()
	pkg := testPackage(t)
	for name, raw := range pkg.Files {
		if err := os.WriteFile(filepath.Join(root, name), raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	db, err := persistence.OpenAppDatabase(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	host := &Host{Package: pkg, Database: db, sourceDirectory: root}
	steps := [][]persistence.AppSQLStatement{{{SQL: "CREATE TABLE notes(text TEXT)"}, {SQL: "INSERT INTO notes VALUES('saved')"}}}
	if _, err := db.Migrate(context.Background(), 1, steps); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "index.html"), []byte("<title>Changed</title>"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := host.reloadSource(true); err != nil {
		t.Fatal(err)
	}
	if host.packageSnapshot().ResourceID != pkg.ResourceID {
		t.Fatal("reload invalidated document CSP resource prefix")
	}
	if string(host.packageSnapshot().Files["index.html"]) != "<title>Changed</title>" {
		t.Fatal("reload did not read source")
	}
	if _, err := db.SQL(context.Background(), 1, persistence.AppSQLStatement{SQL: "SELECT * FROM notes"}, true); err != persistence.ErrAppGeneration {
		t.Fatal("old page survived source reload", err)
	}
	result, err := db.SQL(context.Background(), db.Generation(), persistence.AppSQLStatement{SQL: "SELECT * FROM notes"}, true)
	if err != nil || len(result.Rows) != 1 {
		t.Fatal("source reload lost data", err)
	}
	if err := os.WriteFile(filepath.Join(root, "manifest.json"), []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := host.reloadSource(true); err == nil || host.reloadError == "" {
		t.Fatal("invalid source not reported")
	}
	if db.Generation() != 2 {
		t.Fatal("invalid save replaced the working preview")
	}
}
