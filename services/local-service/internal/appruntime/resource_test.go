package appruntime

import (
	"bytes"
	"encoding/base64"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWasmPackageAndPreview(t *testing.T) {
	dir := foundationDirectory(t)
	module := []byte("\x00asm\x01\x00\x00\x00")
	for _, tc := range []struct {
		name string
		raw  []byte
	}{
		{"bad.wasm", []byte("not a module")},
		{"truncated.wasm", module[:4]},
		{"native.jar", module},
		{"source.go", module},
	} {
		files := testPackage(t).Files
		files[tc.name] = tc.raw
		if _, err := FromFiles(files); err == nil {
			t.Errorf("accepted %s", tc.name)
		}
	}
	if err := os.WriteFile(filepath.Join(dir, "app.wasm"), module, 0600); err != nil {
		t.Fatal(err)
	}
	pkg, err := LoadDirectory(dir)
	if err != nil || !pkg.HasWasm {
		t.Fatalf("WebAssembly package rejected: %v", err)
	}
	if err := pkg.Sign(bytes.Repeat([]byte{1}, 32)); err != nil {
		t.Fatal(err)
	}
	archive, err := pkg.Archive()
	if err != nil {
		t.Fatal(err)
	}
	signed, err := ReadArchive(archive)
	if err != nil || !signed.HasWasm || signed.Digest() != pkg.Digest() {
		t.Fatalf("signed package lost the module: %v", err)
	}
	fetch := func(pkg *Package, file string) *httptest.ResponseRecorder {
		host := &Host{Package: pkg}
		w := httptest.NewRecorder()
		host.Handler().ServeHTTP(w, httptest.NewRequest("GET", "http://127.0.0.1:4000/app-assets/"+pkg.ResourceID+"/"+file, nil))
		return w
	}
	if csp := fetch(testPackage(t), "index.html").Header().Get("Content-Security-Policy"); strings.Contains(csp, "wasm-unsafe-eval") {
		t.Fatal("legacy app gained WebAssembly execution")
	}
	csp := fetch(signed, "index.html").Header().Get("Content-Security-Policy")
	if !strings.Contains(csp, "'wasm-unsafe-eval'") || strings.Contains(csp, "'unsafe-eval'") || !strings.Contains(csp, "connect-src 'none'") || !strings.Contains(csp, "worker-src 'none'") {
		t.Fatal("weak preview sandbox", csp)
	}
	if w := fetch(signed, "app.wasm"); w.Header().Get("Content-Type") != "application/wasm" || !bytes.Equal(w.Body.Bytes(), module) {
		t.Fatal("invalid raw module response")
	}
	if w := fetch(signed, "app.wasm?cove-bytes"); !strings.HasPrefix(w.Header().Get("Content-Type"), "text/javascript") || w.Body.String() != "export default '"+base64.StdEncoding.EncodeToString(module)+"';\n" {
		t.Fatal("invalid module bytes response")
	}
	if w := fetch(signed, "manifest.json?cove-bytes"); w.Code != 404 {
		t.Fatal("manifest exposed")
	}
	// A valid custom section changes the signed bytes without invalidating Wasm.
	signed.Files["app.wasm"] = append(module, 0, 1, 0)
	signature := signed.Files[signatureFile]
	delete(signed.Files, signatureFile)
	if _, err := FromFiles(signed.Files); err != nil {
		t.Fatalf("unsigned module with a custom section was rejected: %v", err)
	}
	signed.Files[signatureFile] = signature
	if _, err := FromFiles(signed.Files); err == nil || !strings.Contains(err.Error(), "signature does not match") {
		t.Fatalf("expected signature mismatch for changed WebAssembly bytes, got %v", err)
	}
}
