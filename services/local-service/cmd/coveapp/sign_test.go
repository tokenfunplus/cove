package main

import (
	"io"
	"os"
	"path/filepath"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
)

func TestSigningCLI(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(root, "app")
	if err := os.Mkdir(src, 0700); err != nil {
		t.Fatal(err)
	}
	manifest := `{"format":"cove.browser-app/1","publisher":"test","app":"notes","name":"Notes","version":"1.0.0","entry":"index.html","capabilities":[]}`
	for name, raw := range map[string]string{"manifest.json": manifest, "index.html": "<!doctype html><title>Notes</title>"} {
		if err := os.WriteFile(filepath.Join(src, name), []byte(raw), 0600); err != nil {
			t.Fatal(err)
		}
	}
	key := filepath.Join(root, "key")
	out := filepath.Join(root, "notes.coveapp")
	if err := run([]string{"keygen", key}, io.Discard); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(key)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("key permissions", err)
	}
	if err = run([]string{"keygen", key}, io.Discard); err == nil {
		t.Fatal("key overwritten")
	}
	if err = run([]string{"sign", src, key, filepath.Join(src, "out.coveapp")}, io.Discard); err == nil {
		t.Fatal("output included in source")
	}
	alias := filepath.Join(root, "alias")
	if err = os.Symlink(src, alias); err != nil {
		t.Fatal(err)
	}
	if err = run([]string{"sign", src, key, filepath.Join(alias, "out.coveapp")}, io.Discard); err == nil {
		t.Fatal("output alias included in source")
	}
	if err = run([]string{"sign", src, key, out}, io.Discard); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(out)
	if err != nil {
		t.Fatal(err)
	}
	pkg, err := appruntime.ReadArchive(raw)
	if err != nil || pkg.PublisherKey == "" {
		t.Fatal("signature verification", err)
	}
	if len(pkg.Files) != 3 {
		t.Fatal("unexpected package resources")
	}
}
