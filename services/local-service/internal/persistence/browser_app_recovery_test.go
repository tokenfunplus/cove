package persistence

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
)

func recoveryCopy(t *testing.T, store *BrowserApps) BrowserInstance {
	t.Helper()
	release, err := store.SaveRelease(BrowserRelease{Publisher: "tests", App: "notes", Version: "1.0.0", Digest: uuid.NewString()}, map[string][]byte{"index.html": []byte("Notes")})
	if err != nil {
		t.Fatal(err)
	}
	row, err := store.Create(release.ID, "Notes", []string{"chat.attach"}, false)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Database(row.ID, row.Generation, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Migrate(context.Background(), row.Generation, [][]AppSQLStatement{{{SQL: "CREATE TABLE notes(text TEXT)"}, {SQL: "INSERT INTO notes VALUES('original')"}}}); err != nil {
		t.Fatal(err)
	}
	return row
}
func TestBrowserReplacementRollbackBeforeRegistryCommit(t *testing.T) {
	for _, purpose := range []string{"import", "recovery"} {
		t.Run(purpose, func(t *testing.T) {
			root := t.TempDir()
			store, err := OpenBrowserApps(root)
			if err != nil {
				t.Fatal(err)
			}
			row := recoveryCopy(t, store)
			db, _ := store.Database(row.ID, row.Generation, false)
			conn, err := db.connection(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			if err := store.beginReplacementLocked(t.Context(), db, conn, row, purpose); err != nil {
				t.Fatal(err)
			}
			before := filepath.Join(db.directory, store.index.Replacements[row.ID].Before)
			// Simulate a durable data replacement followed by process loss before the
			// registry commit. No normal rollback/defer runs in this intermediate state.
			if _, err := conn.ExecContext(t.Context(), "UPDATE notes SET text='replacement'"); err != nil {
				t.Fatal(err)
			}
			conn.Close()
			if _, err := store.Database(row.ID, row.Generation, false); !errors.Is(err, ErrBrowserAppRecovery) {
				t.Fatal("pending replacement admitted SQL", err)
			}
			store.Close()
			store, err = OpenBrowserApps(root)
			if err != nil {
				t.Fatal(err)
			}
			defer store.Close()
			actual, err := store.Instance(row.ID)
			if err != nil || actual.Generation != row.Generation || actual.ReleaseID != row.ReleaseID || len(actual.Grants) != 1 {
				t.Fatal("registry rollback lost identity/grants", actual, err)
			}
			db, _ = store.Database(row.ID, row.Generation, false)
			out, err := db.SQL(t.Context(), row.Generation, AppSQLStatement{SQL: "SELECT text FROM notes"}, true)
			if err != nil || out.Rows[0]["text"] != "original" {
				t.Fatal("data rollback failed", out, err)
			}
			if _, err := os.Stat(before); !os.IsNotExist(err) {
				t.Fatal("consumed rollback snapshot retained", err)
			}
		})
	}
}

func TestCommittedReplacementRemovesItsRollbackSnapshot(t *testing.T) {
	store, err := OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	row := recoveryCopy(t, store)
	db, err := store.Database(row.ID, row.Generation, false)
	if err != nil {
		t.Fatal(err)
	}
	conn, err := db.connection(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if err := store.beginReplacementLocked(t.Context(), db, conn, row, "import"); err != nil {
		t.Fatal(err)
	}
	conn.Close()
	before := filepath.Join(db.directory, store.index.Replacements[row.ID].Before)
	if err := store.finishReplacementLocked(row); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(before); !os.IsNotExist(err) {
		t.Fatal("committed snapshot retained", err)
	}
}

func TestInstalledCopyExportAndRecoveryDoNotRetainConsumedBackups(t *testing.T) {
	store, err := OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	row := recoveryCopy(t, store)
	db, err := store.Database(row.ID, row.Generation, false)
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		raw, err := store.Snapshot(t.Context(), row.ID)
		if err != nil || len(raw) < 100 {
			t.Fatal("export failed", err)
		}
		if _, err := os.Stat(filepath.Join(db.directory, "backup.sqlite")); !os.IsNotExist(err) {
			t.Fatal("export retained a snapshot", err)
		}
	}
	release, err := store.SaveRelease(BrowserRelease{Publisher: "tests", App: "notes", Version: "1.1.0", Digest: uuid.NewString()}, map[string][]byte{"index.html": []byte("Updated notes")})
	if err != nil {
		t.Fatal(err)
	}
	updated, err := store.Upgrade(t.Context(), row.ID, release.ID, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	backup := filepath.Join(db.directory, updated.PreviousBackup)
	if _, err := os.Stat(backup); err != nil {
		t.Fatal("upgrade recovery pair missing", err)
	}
	expected := BrowserDatabaseVersion{Generation: updated.Generation, ReleaseID: updated.ReleaseID}
	recovered, err := store.RecoverUpgrade(t.Context(), row.ID, expected)
	if err != nil || recovered.ReleaseID != row.ReleaseID {
		t.Fatal("recovery failed", recovered, err)
	}
	if _, err := os.Stat(backup); !os.IsNotExist(err) {
		t.Fatal("consumed upgrade backup retained", err)
	}
	out, err := db.SQL(t.Context(), recovered.Generation, AppSQLStatement{SQL: "SELECT text FROM notes"}, true)
	if err != nil || len(out.Rows) != 1 || out.Rows[0]["text"] != "original" {
		t.Fatal("cleanup changed restored data", out, err)
	}
}
func TestBrowserDatabaseReplacementRejectsAStaleConfirmation(t *testing.T) {
	for _, restoreFirst := range []bool{true, false} {
		name := "recover-then-restore"
		if restoreFirst {
			name = "restore-then-recover"
		}
		t.Run(name, func(t *testing.T) {
			ctx := t.Context()
			store, err := OpenBrowserApps(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			defer store.Close()

			original := recoveryCopy(t, store)
			release, err := store.SaveRelease(BrowserRelease{
				Publisher: "tests", App: "notes", Version: "2.0.0", Digest: uuid.NewString(),
			}, map[string][]byte{"index.html": []byte("Updated notes")})
			if err != nil {
				t.Fatal(err)
			}
			updated, err := store.Upgrade(ctx, original.ID, release.ID, nil, nil)
			if err != nil {
				t.Fatal(err)
			}
			previousRelease := BrowserDatabaseVersion{Generation: updated.Generation, ReleaseID: original.ReleaseID}
			snapshot, err := store.Snapshot(ctx, updated.ID)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := store.ImportDatabase(ctx, updated.ID, previousRelease, snapshot); !errors.Is(err, ErrAppGeneration) {
				t.Fatalf("wrong release with matching generation was accepted: %v", err)
			}
			expected := BrowserDatabaseVersion{Generation: updated.Generation, ReleaseID: updated.ReleaseID}
			restore := func() (BrowserInstance, error) { return store.ImportDatabase(ctx, updated.ID, expected, snapshot) }
			recover := func() (BrowserInstance, error) { return store.RecoverUpgrade(ctx, updated.ID, expected) }
			first, second := recover, restore
			if restoreFirst {
				first, second = restore, recover
			}
			winner, err := first()
			if err != nil {
				t.Fatal(err)
			}
			if _, err := second(); !errors.Is(err, ErrAppGeneration) {
				t.Fatalf("stale operation was accepted: %v", err)
			}
			current, err := store.Instance(updated.ID)
			if err != nil || current.Generation != updated.Generation+1 || current.ReleaseID != winner.ReleaseID {
				t.Fatalf("stale operation changed the copy: %+v, %v", current, err)
			}
		})
	}
}

func TestBrowserDeletionTombstoneRetainsRetryAcrossRestart(t *testing.T) {
	root := t.TempDir()
	store, err := OpenBrowserApps(root)
	if err != nil {
		t.Fatal(err)
	}
	row := recoveryCopy(t, store)
	store.Close()
	// A persisted tombstone models failure after registry removal but before
	// RemoveAll; the original directory intentionally remains on disk.
	delete(store.index.Instances, row.ID)
	store.index.Deletions[row.ID] = true
	if err := store.saveLocked(); err != nil {
		t.Fatal(err)
	}
	store, err = OpenBrowserApps(root)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if _, err := os.Stat(filepath.Join(root, "instances", row.ID)); !os.IsNotExist(err) {
		t.Fatal("startup did not finish deletion", err)
	}
	if len(store.index.Deletions) != 0 {
		t.Fatal("completed deletion retained a tombstone")
	}
}
func TestBrowserDeletionFailureKeepsCopyRegistered(t *testing.T) {
	root := t.TempDir()
	store, err := OpenBrowserApps(root)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	row := recoveryCopy(t, store)
	store.root = filepath.Join(root, "missing")
	if err := store.Delete(row.ID); err == nil {
		t.Fatal("expected registry write failure")
	}
	store.root = root
	if _, err := store.Instance(row.ID); err != nil {
		t.Fatal("failed deletion removed registry copy", err)
	}
	if err := store.Delete(row.ID); err != nil {
		t.Fatal("deletion could not retry", err)
	}
}
