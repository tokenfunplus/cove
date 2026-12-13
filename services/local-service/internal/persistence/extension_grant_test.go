package persistence

import (
	"bytes"
	"errors"
	"io"
	"os"
	"testing"
)

func TestExtensionGrantFileInvalidatedBeforeRemoval(t *testing.T) {
	f := ExtensionGrantFile{Root: t.TempDir()}
	if err := f.Save([]byte("previous long grant with scope")); err != nil {
		t.Fatal(err)
	}
	// Keep the original file descriptor to inspect the contents after unlink.
	previous, err := os.Open(f.path())
	if err != nil {
		t.Fatal(err)
	}
	defer previous.Close()
	revoked := []byte("revoked")
	if err := f.Clear(revoked); err != nil {
		t.Fatal(err)
	}
	data, err := io.ReadAll(previous)
	if err != nil || !bytes.Equal(data, revoked) {
		t.Fatal("file was unlinked before invalidation")
	}
	if _, err := f.Load(); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("grant file still present")
	}
	if err := f.Clear(revoked); err != nil {
		t.Fatal(err)
	}
}
