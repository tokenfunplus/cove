package persistence

import (
	"os"
	"path/filepath"
	"testing"
)

func TestBrowserStorageCountsDatabaseBackupsAndSharedRelease(t *testing.T) {
	root := t.TempDir()
	store, err := OpenBrowserApps(root)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	row := recoveryCopy(t, store)
	if _, err := store.BrowserStorage("../"); err == nil {
		t.Fatal("accepted unknown app")
	}
	dir := filepath.Join(root, "instances", row.ID)
	if err := os.WriteFile(filepath.Join(dir, "before-import-11111111-1111-4111-8111-111111111111.sqlite"), []byte("copy"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(dir, "data.sqlite"), filepath.Join(dir, "linked.sqlite")); err != nil {
		t.Fatal(err)
	}
	sizes, err := store.BrowserStorage(row.ID)
	if err != nil || sizes.Database <= 0 || sizes.Backups != 4 || sizes.Package != 5 {
		t.Fatalf("unexpected storage counts: %+v %v", sizes, err)
	}
}

func TestBrowserTaskCountsOnlyActiveAndRetainedWork(t *testing.T) {
	store, err := OpenAppRuntimeTasks(nil, filepath.Join(t.TempDir(), "tasks.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.CloseTasks()
	ctx := t.Context()
	for _, id := range []string{"live", "retained", "done"} {
		if err := store.BeginAppTask(ctx, "browser:one", id, "fingerprint", "{}"); err != nil {
			t.Fatal(err)
		}
	}
	if err := store.BeginAppTask(ctx, "preview", "preview", "fingerprint", "{}"); err != nil {
		t.Fatal(err)
	}
	if err := store.StageRuntimeSettlement(ctx, RuntimeSettlement{Instance: "browser:one", ID: "retained", Fingerprint: "fingerprint", State: "completed", Result: "retained"}); err != nil {
		t.Fatal(err)
	}
	if err := store.FinishAppTask(ctx, "browser:one", "done", "completed", "saved", ""); err != nil {
		t.Fatal(err)
	}
	counts, err := store.BrowserTaskCounts(ctx, "", "")
	if err != nil || len(counts) != 1 || counts["one"] != (BrowserTaskCounts{Background: 1, Waiting: 1}) {
		t.Fatalf("unexpected task counts: %+v %v", counts, err)
	}
}
