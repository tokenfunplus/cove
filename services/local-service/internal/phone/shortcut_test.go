package phone

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"
)

func TestShortcutIsPinnedAndBounded(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "Shortcuts"), 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, "Shortcuts", "Morsel Sync Steps.shortcut")
	contents := []byte("fixture")
	sum := sha256.Sum256(contents)
	pin := hex.EncodeToString(sum[:])
	if err := os.WriteFile(file, contents, 0600); err != nil {
		t.Fatal(err)
	}
	if got, err := readPinnedSteps(dir, pin); err != nil || string(got) != "fixture" {
		t.Fatal("pinned fixture unavailable")
	}
	for _, n := range []int{0, 6, 129 << 10} {
		if err := os.WriteFile(file, make([]byte, n), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := readPinnedSteps(dir, pin); err == nil {
			t.Fatal("untrusted shortcut")
		}
	}
}
