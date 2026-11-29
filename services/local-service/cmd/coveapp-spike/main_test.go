package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSpikeRefusesUnrelatedDataDirectory(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "cove.sqlite"), []byte("unrelated"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := prepareDataDirectory(root); err == nil {
		t.Fatal("unrelated data directory accepted")
	}
	raw, err := os.ReadFile(filepath.Join(root, "cove.sqlite"))
	if err != nil || string(raw) != "unrelated" {
		t.Fatal("existing data changed")
	}
	owned := t.TempDir()
	if err := prepareDataDirectory(owned); err != nil {
		t.Fatal(err)
	}
	if err := prepareDataDirectory(owned); err != nil {
		t.Fatalf("owned directory rejected on restart: %v", err)
	}
}

func TestLaunchDescriptorRemainsPrivateWhenReplaced(t *testing.T) {
	path := filepath.Join(t.TempDir(), "launch.json")
	if err := os.WriteFile(path, []byte("old"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := writeLaunchDescriptor(path, []byte(`{"url":"synthetic-test"}`)); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0600 {
		t.Fatalf("launch descriptor permissions: %v", info.Mode().Perm())
	}
}
