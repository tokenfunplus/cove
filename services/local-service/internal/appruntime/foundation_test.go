package appruntime

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMinimumHostBeforeUnknownFields(t *testing.T) {
	dir := foundationDirectory(t)
	raw, err := os.ReadFile(filepath.Join(dir, "manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	var manifest map[string]any
	if err = json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}
	manifest["min_host_version"] = "99.0.0"
	manifest["future_feature"] = true
	raw, _ = json.Marshal(manifest)
	os.WriteFile(filepath.Join(dir, "manifest.json"), raw, 0600)
	_, err = LoadDirectory(dir)
	if err == nil || !strings.Contains(err.Error(), "update Cove") {
		t.Fatalf("expected upgrade instruction: %v", err)
	}
	manifest["min_host_version"] = HostVersion()
	raw, _ = json.Marshal(manifest)
	os.WriteFile(filepath.Join(dir, "manifest.json"), raw, 0600)
	_, err = LoadDirectory(dir)
	if err == nil || !strings.Contains(err.Error(), "unknown field") {
		t.Fatalf("supported versions retain strict validation: %v", err)
	}
}
func TestHostVersionOrdering(t *testing.T) {
	for _, v := range []string{"0.0.0", "0.1.0-alpha.99", "0.1.0-beta.14", HostVersion()} {
		if err := checkHostVersion(v); err != nil {
			t.Fatal(v, err)
		}
	}
	for _, v := range []string{"9.0.0", "01.0.0", "1.0.0-beta.01"} {
		if checkHostVersion(v) == nil {
			t.Fatalf("accepted %s", v)
		}
	}
}
func TestFinderMetadataConsistentWithoutWeakeningArchiveChecks(t *testing.T) {
	dir := foundationDirectory(t)
	base, err := LoadDirectory(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{".DS_Store", "assets/._card.png", "__MACOSX/._index.html"} {
		target := filepath.Join(dir, name)
		os.MkdirAll(filepath.Dir(target), 0700)
		os.WriteFile(target, []byte("Finder data"), 0600)
	}
	withMetadata, err := LoadDirectory(dir)
	if err != nil || withMetadata.Digest() != base.Digest() {
		t.Fatalf("directory metadata changed package: %v", err)
	}
	archive := func(extra string) []byte {
		var buffer bytes.Buffer
		writer := zip.NewWriter(&buffer)
		for name, raw := range base.Files {
			entry, _ := writer.Create(name)
			entry.Write(raw)
		}
		for _, name := range []string{".DS_Store", "assets/._card.png", "__MACOSX/._index.html", extra} {
			if name != "" {
				entry, _ := writer.Create(name)
				entry.Write([]byte("metadata"))
			}
		}
		writer.Close()
		return buffer.Bytes()
	}
	zipped, err := ReadArchive(archive(""))
	if err != nil || zipped.Digest() != base.Digest() {
		t.Fatalf("archive metadata changed package: %v", err)
	}
	for _, path := range []string{"__MACOSX/../escape.js", "__MACOSX/../../escape.js", "assets/.secret.json", "assets/._card.png"} {
		if _, err = ReadArchive(archive(path)); err == nil {
			t.Fatalf("accepted unsafe/duplicate archive path %s", path)
		}
	}
}

func foundationDirectory(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	for name, raw := range testPackage(t).Files {
		if err := os.WriteFile(filepath.Join(dir, name), raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func TestFinderMetadataPreservesSignatureVerification(t *testing.T) {
	pkg := testPackage(t)
	if err := pkg.Sign(bytes.Repeat([]byte{7}, 32)); err != nil {
		t.Fatal(err)
	}
	files := make(map[string][]byte)
	for name, raw := range pkg.Files {
		files[name] = raw
	}
	files["__MACOSX/._index.html"] = []byte("Finder metadata")
	loaded, err := FromFiles(files)
	if err != nil || loaded.PublisherKey != pkg.PublisherKey {
		t.Fatalf("valid signature with Finder metadata: %v", err)
	}
	files["index.html"] = []byte("modified App code")
	if _, err = FromFiles(files); err == nil {
		t.Fatal("metadata filtering bypassed signature verification")
	}
}

func TestAuthorWarningsDoNotAlterPackageIdentity(t *testing.T) {
	files := testPackage(t).Files
	files["custom.js"] = []byte(`cove.ai.generate("example"); parent.postMessage({}, "*");`)
	pkg, err := FromFiles(files)
	if err != nil {
		t.Fatal(err)
	}
	if len(pkg.Warnings) != 2 {
		t.Fatalf("expected capability and raw message warnings: %v", pkg.Warnings)
	}
	original := pkg.Digest()
	pkg.Warnings = nil
	if pkg.Digest() != original {
		t.Fatal("warnings changed immutable package identity")
	}
}

func TestPhotoStorageNeedsNoCapabilityButExportNeedsFileSave(t *testing.T) {
	base := testPackage(t)
	files := base.Files
	files["album.js"] = []byte(`cove.media.put({dataUrl}); cove.media.export({name:"print.png", dataUrl})`)
	pkg, err := FromFiles(files)
	if err != nil {
		t.Fatal(err)
	}
	if len(pkg.Warnings) != 1 || !strings.Contains(pkg.Warnings[0], "cove.media.export requires manifest capability files.save") {
		t.Fatal(pkg.Warnings)
	}
	manifest := base.Manifest
	manifest.Capabilities = []string{"files.save"}
	files["manifest.json"], _ = json.Marshal(manifest)
	pkg, err = FromFiles(files)
	if err != nil || len(pkg.Warnings) != 0 {
		t.Fatal("declared media export rejected", err)
	}
}

func TestAudioRequiresSeparateOpenAndFileSavePermissions(t *testing.T) {
	base := testPackage(t)
	files := base.Files
	files["audio.js"] = []byte(`cove.audio.open(); cove.audio.save({name:"edited.wav",bytes})`)
	manifest := base.Manifest
	manifest.Capabilities = []string{"files.open"}
	files["manifest.json"], _ = json.Marshal(manifest)
	pkg, err := FromFiles(files)
	if err != nil {
		t.Fatal(err)
	}
	if len(pkg.Warnings) != 2 || !strings.Contains(pkg.Warnings[0], "cove.audio.open requires manifest capability audio.open") ||
		!strings.Contains(pkg.Warnings[1], "cove.audio.save requires manifest capability files.save") {
		t.Fatalf("expected both audio capability warnings, got %v", pkg.Warnings)
	}
	manifest.Capabilities = []string{"audio.open", "files.save"}
	files["manifest.json"], _ = json.Marshal(manifest)
	if pkg, err = FromFiles(files); err != nil || len(pkg.Warnings) != 0 {
		t.Fatal("declared audio operations rejected", err)
	}
	manifest.Capabilities = []string{"audio.save"}
	files["manifest.json"], _ = json.Marshal(manifest)
	if _, err = FromFiles(files); err == nil {
		t.Fatal("audio.save is a method, not a grant")
	}
}

func TestCameraCaptureRequiresItsOwnManifestCapability(t *testing.T) {
	base := testPackage(t)
	files := base.Files
	files["booth.js"] = []byte(`window.cove.camera.capture({count: 4})`)
	pkg, err := FromFiles(files)
	if err != nil {
		t.Fatal(err)
	}
	if len(pkg.Warnings) != 1 || !strings.Contains(pkg.Warnings[0], "requires manifest capability camera.capture") {
		t.Fatalf("expected a warning for undeclared camera capture, got %v", pkg.Warnings)
	}
	manifest := base.Manifest
	manifest.MinHostVersion = HostVersion()
	manifest.Capabilities = []string{"camera.capture"}
	files["manifest.json"], _ = json.Marshal(manifest)
	pkg, err = FromFiles(files)
	if err != nil || len(pkg.Warnings) != 0 {
		t.Fatalf("declared camera capture rejected: %v", err)
	}
	manifest.Capabilities = []string{"camera"}
	files["manifest.json"], _ = json.Marshal(manifest)
	if _, err := FromFiles(files); err == nil {
		t.Fatal("accepted a general camera grant")
	}
}

func TestFinderMetadataHasSeparateEntryAndResourceLimits(t *testing.T) {
	base := testPackage(t)
	files := make(map[string][]byte)
	for name, data := range base.Files {
		files[name] = data
	}
	for i := len(files); i < maxPackageFiles; i++ {
		files[fmt.Sprintf("resource-%03d.txt", i)] = []byte("resource")
	}
	plain, err := FromFiles(files)
	if err != nil {
		t.Fatal(err)
	}
	archive := func(entries map[string][]byte) []byte {
		var buffer bytes.Buffer
		writer := zip.NewWriter(&buffer)
		for name, data := range entries {
			entry, err := writer.Create(name)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = entry.Write(data); err != nil {
				t.Fatal(err)
			}
		}
		if err := writer.Close(); err != nil {
			t.Fatal(err)
		}
		return buffer.Bytes()
	}
	// A full resource set remains importable with one Finder sidecar per file.
	for name := range plain.Files {
		files["__MACOSX/._"+name] = []byte("metadata")
	}
	files[".DS_Store"] = []byte("metadata")
	for _, load := range []func() (*Package, error){
		func() (*Package, error) { return FromFiles(files) },
		func() (*Package, error) { return ReadArchive(archive(files)) },
	} {
		loaded, err := load()
		if err != nil || loaded.Digest() != plain.Digest() {
			t.Fatalf("Finder sidecars consumed resource quota: %v", err)
		}
	}
	files["extra.txt"] = []byte("one real resource too many")
	if _, err := ReadArchive(archive(files)); err == nil || !strings.Contains(err.Error(), "too many package files") {
		t.Fatalf("real resource quota bypassed: %v", err)
	}
	delete(files, "extra.txt")
	for i := len(files); i <= maxArchiveEntries; i++ {
		files[fmt.Sprintf("__MACOSX/._extra-%d", i)] = nil
	}
	if _, err := ReadArchive(archive(files)); err == nil || !strings.Contains(err.Error(), "too many archive entries") {
		t.Fatalf("metadata entry quota bypassed: %v", err)
	}
	if _, err := FromFiles(files); err == nil {
		t.Fatal("direct import bypassed total entry quota")
	}
	oversized := map[string][]byte{".DS_Store": make([]byte, maxPackageBytes+1)}
	if _, err := FromFiles(oversized); err == nil || !strings.Contains(err.Error(), "32 MiB") {
		t.Fatalf("ignored metadata bypassed byte quota: %v", err)
	}
	if _, err := ReadArchive(archive(oversized)); err == nil || !strings.Contains(err.Error(), "32 MiB") {
		t.Fatalf("compressed metadata bypassed expanded-byte quota: %v", err)
	}
}
