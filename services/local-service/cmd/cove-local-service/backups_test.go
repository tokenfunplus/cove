package main

import (
	"bytes"
	"encoding/json"
	"path/filepath"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/vault"
)

func TestBackupCommandRequiresStoppedServiceAndOnlyReturnsMetadata(t *testing.T) {
	root := t.TempDir()
	volume, err := vault.Open(root, false)
	if err != nil {
		t.Fatal(err)
	}
	store, err := persistence.OpenSQLite(filepath.Join(root, "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.CreateConversation(t.Context(), "synthetic private title"); err != nil {
		t.Fatal(err)
	}
	if err = store.Close(); err != nil {
		t.Fatal(err)
	}
	var result bytes.Buffer
	if err := runBackupCommand(root, false, "", &result); err == nil || result.Len() != 0 {
		t.Fatal("backup started while the data folder was in use")
	}
	if err = volume.Close(); err != nil {
		t.Fatal(err)
	}
	run := func(list bool, restore string) []persistence.Backup {
		t.Helper()
		result.Reset()
		if err := runBackupCommand(root, list, restore, &result); err != nil {
			t.Fatal(err)
		}
		if bytes.Contains(result.Bytes(), []byte("private title")) || bytes.Contains(result.Bytes(), []byte(root)) {
			t.Fatal("command output included private data")
		}
		var items []persistence.Backup
		if err := json.Unmarshal(result.Bytes(), &items); err != nil {
			t.Fatal(err)
		}
		return items
	}
	if len(run(true, "")) != 0 {
		t.Fatal("created backup on list")
	}
	items := run(false, "")
	if len(items) != 1 || items[0].Reason != "manual" || items[0].Bytes == 0 {
		t.Fatal("missing backup")
	}
	restore := run(false, items[0].ID)
	if len(restore) != 1 || restore[0].Reason != "restore" || len(run(true, "")) != 2 {
		t.Fatal("missing recovery point")
	}
}
