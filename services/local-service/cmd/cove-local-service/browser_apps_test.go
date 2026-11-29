package main

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestAppStartupFailurePreservesFilesAndCoreChat(t *testing.T) {
	for _, fixture := range []struct{ name, file string }{
		{"registry", "browser-apps/registry.json"},
		{"tasks", "browser-app-tasks.sqlite"},
		{"settlement", "browser-app-tasks.sqlite.pending/broken.json"},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			directory := t.TempDir()
			core, err := persistence.OpenSQLite(filepath.Join(directory, "cove.sqlite"))
			if err != nil {
				t.Fatal(err)
			}
			defer core.Close()
			conversation, err := core.CreateConversation(t.Context(), "Retained chat")
			if err != nil {
				t.Fatal(err)
			}
			file := filepath.Join(directory, fixture.file)
			if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(file, []byte("broken fixture"), 0600); err != nil {
				t.Fatal(err)
			}
			apps, tasks, err := openBrowserAppStores(core, directory)
			if err == nil || apps != nil || tasks != nil {
				t.Fatal("failed stores remained usable", err)
			}
			raw, err := os.ReadFile(file)
			if err != nil || string(raw) != "broken fixture" {
				t.Fatal("App files were reset", err)
			}
			view, err := core.LoadConversation(t.Context(), conversation.ID)
			if err != nil || view.ID != conversation.ID {
				t.Fatal("core history unavailable", err)
			}
			if _, err := core.CreateConversation(t.Context(), "New chat"); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestAppStoresCanRetryAfterRegistryRepair(t *testing.T) {
	directory := t.TempDir()
	core, err := persistence.OpenSQLite(filepath.Join(directory, "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	apps, tasks, err := openBrowserAppStores(core, directory)
	if err != nil {
		t.Fatal(err)
	}
	apps.Close()
	tasks.CloseTasks()
	file := filepath.Join(directory, "browser-apps", "registry.json")
	if err := os.WriteFile(file, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, _, err := openBrowserAppStores(core, directory); err == nil {
		t.Fatal("invalid registry accepted")
	}
	if err := os.WriteFile(file, []byte(`{"version":1,"releases":{},"instances":{}}`), 0600); err != nil {
		t.Fatal(err)
	}
	apps, tasks, err = openBrowserAppStores(core, directory)
	if err != nil {
		t.Fatal("repaired store cannot reopen", err)
	}
	defer apps.Close()
	defer tasks.CloseTasks()
}
