package persistence

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestBrowserAppPathsRejectUntrustedCopyAndBackupNames(t *testing.T) {
	root := t.TempDir()
	store, err := OpenBrowserApps(root)
	if err != nil {
		t.Fatal(err)
	}
	row := recoveryCopy(t, store)
	defer store.Close()

	// Settings are request-supplied, but must never replace storage identities
	// or the host-owned recovery filename used by upgrade cleanup.
	request := row
	request.PreviousBackup = "../../outside.sqlite"
	request.PreviousReleaseID = "../../outside"
	request.ReleaseID = "../../outside"
	request.Generation++
	configured, err := store.Configure(request, row.Revision)
	if err != nil {
		t.Fatal(err)
	}
	if configured.PreviousBackup != row.PreviousBackup || configured.PreviousReleaseID != row.PreviousReleaseID || configured.ReleaseID != row.ReleaseID || configured.Generation != row.Generation {
		t.Fatal("settings replaced host-owned storage metadata")
	}
	for _, id := range []string{"..", "../outside", "/tmp/outside", row.ID + "/../outside", "urn:uuid:" + row.ID} {
		if _, err := store.Database(id, row.Generation, false); err == nil {
			t.Fatalf("unregistered copy path accepted: %q", id)
		}
		if err := store.Delete(id); err == nil {
			t.Fatalf("unsafe deletion path accepted: %q", id)
		}
	}
	for _, name := range []string{"../outside.sqlite", "/tmp/outside.sqlite", "upgrade-../outside.sqlite", "upgrade-" + row.ID + ".sqlite/../outside"} {
		store.index.Instances[row.ID] = row
		corrupt := row
		corrupt.PreviousBackup = name
		store.index.Instances[row.ID] = corrupt
		if _, err := store.Upgrade(t.Context(), row.ID, row.ReleaseID, nil, nil); err == nil {
			t.Fatalf("unsafe upgrade backup accepted: %q", name)
		}
	}
	store.index.Instances[row.ID] = row
}

func TestBrowserAppRegistryRejectsTraversalBeforeOpeningStorage(t *testing.T) {
	for _, corruptID := range []bool{true, false} {
		root := t.TempDir()
		store, err := OpenBrowserApps(root)
		if err != nil {
			t.Fatal(err)
		}
		row := recoveryCopy(t, store)
		if err := store.Close(); err != nil {
			t.Fatal(err)
		}
		if corruptID {
			delete(store.index.Instances, row.ID)
			row.ID = "../outside"
		} else {
			row.PreviousBackup = "../outside.sqlite"
		}
		store.index.Instances[row.ID] = row
		raw, err := json.Marshal(store.index)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(root, "registry.json"), raw, 0600); err != nil {
			t.Fatal(err)
		}
		if opened, err := OpenBrowserApps(root); err == nil {
			opened.Close()
			t.Fatal("corrupt registry admitted an unsafe storage path")
		}
	}
}

func TestAppSQLGuardrailsApplyToEveryExecutionEntry(t *testing.T) {
	app, err := OpenAppDatabase(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	for _, source := range []string{
		"ATTACH DATABASE '../core.sqlite' AS core",
		"/* bypass */ PRAGMA writable_schema=ON",
		"VACUUM INTO '../outside.sqlite'",
		"SELECT * FROM 'pragma_database_list'",
		"SELECT 'load_extension'('../extension')",
		"SELECT readfile('../core.sqlite')",
		"DROP TABLE [_cove_migrations]",
		"SELECT 1; DELETE FROM notes",
	} {
		statement := AppSQLStatement{SQL: source}
		for _, query := range []bool{false, true} {
			if _, err := app.SQL(t.Context(), 1, statement, query); err == nil {
				t.Fatalf("SQL entry accepted %q (query=%v)", source, query)
			}
		}
		if err := app.Transaction(t.Context(), 1, []AppSQLStatement{statement}); err == nil {
			t.Fatalf("transaction accepted %q", source)
		}
		if _, err := app.Migrate(t.Context(), 1, [][]AppSQLStatement{{statement}}); err == nil {
			t.Fatalf("migration accepted %q", source)
		}
	}
	// SQL-shaped user content remains a bound value, not a second statement.
	value := "'); ATTACH DATABASE '../core.sqlite' AS core; --"
	if _, err := app.Migrate(t.Context(), 1, [][]AppSQLStatement{{{SQL: "CREATE TABLE notes(body TEXT)"}}}); err != nil {
		t.Fatal(err)
	}
	if _, err := app.SQL(t.Context(), 1, AppSQLStatement{SQL: "INSERT INTO notes VALUES (?)", Params: []any{value}}, false); err != nil {
		t.Fatal(err)
	}
	result, err := app.SQL(t.Context(), 1, AppSQLStatement{SQL: "SELECT body FROM notes"}, true)
	if err != nil || len(result.Rows) != 1 || result.Rows[0]["body"] != value {
		t.Fatal("parameterized user content changed", result, err)
	}
}
