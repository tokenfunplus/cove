package persistence

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestAppDatabaseAtomicMigrationAndIsolation(t *testing.T) {
	ctx := context.Background()
	first, err := OpenAppDatabase(filepath.Join(t.TempDir(), "one"))
	if err != nil {
		t.Fatal(err)
	}
	defer first.Close()
	second, err := OpenAppDatabase(filepath.Join(t.TempDir(), "two"))
	if err != nil {
		t.Fatal(err)
	}
	defer second.Close()
	steps := [][]AppSQLStatement{{{SQL: "CREATE TABLE notes (body TEXT NOT NULL)"}, {SQL: "INSERT INTO notes VALUES (?)", Params: []any{"original"}}}}
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if v, err := first.Migrate(ctx, 1, steps); err != nil || v != 1 {
				t.Errorf("concurrent migrate: %d %v", v, err)
			}
		}()
	}
	wg.Wait()
	result, err := first.SQL(ctx, 1, AppSQLStatement{SQL: "SELECT body FROM notes"}, true)
	if err != nil || len(result.Rows) != 1 || result.Rows[0]["body"] != "original" {
		t.Fatalf("migration repeated or lost: %#v %v", result, err)
	}
	if _, err = second.SQL(ctx, 1, AppSQLStatement{SQL: "SELECT body FROM notes"}, true); err == nil {
		t.Fatal("other instance saw first instance's table")
	}
	broken := append(append([][]AppSQLStatement{}, steps...), []AppSQLStatement{{SQL: "ALTER TABLE notes ADD COLUMN extra TEXT"}, {SQL: "INSERT INTO missing VALUES (1)"}})
	if _, err = first.Migrate(ctx, 1, broken); err == nil {
		t.Fatal("expected failed migration")
	}
	if _, err = first.SQL(ctx, 1, AppSQLStatement{SQL: "SELECT extra FROM notes"}, true); err == nil {
		t.Fatal("failed migration kept partial schema")
	}
	if v, err := first.Migrate(ctx, 1, steps); err != nil || v != 1 {
		t.Fatalf("rollback lost version: %d %v", v, err)
	}
	if _, err = first.Migrate(ctx, 1, nil); err == nil {
		t.Fatal("older schema accepted")
	}
}

func TestAppDatabaseBackupRestoreAndReopenedConnection(t *testing.T) {
	ctx := context.Background()
	app, err := OpenAppDatabase(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	if _, err = app.Migrate(ctx, 1, [][]AppSQLStatement{{{SQL: "CREATE TABLE notes(body TEXT)"}, {SQL: "INSERT INTO notes VALUES (?)", Params: []any{"saved"}}}}); err != nil {
		t.Fatal(err)
	}
	conn, err := app.connection(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = conn.ExecContext(ctx, "PRAGMA journal_mode=WAL"); err != nil {
		t.Fatal(err)
	}
	conn.Close()
	if err = app.Backup(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err = app.SQL(ctx, 1, AppSQLStatement{SQL: "DELETE FROM notes"}, false); err != nil {
		t.Fatal(err)
	}
	if err = app.Restore(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err = app.SQL(ctx, 1, AppSQLStatement{SQL: "SELECT body FROM notes"}, true); !errors.Is(err, ErrAppGeneration) {
		t.Fatalf("old generation: %v", err)
	}
	result, err := app.SQL(ctx, app.Generation(), AppSQLStatement{SQL: "SELECT body FROM notes"}, true)
	if err != nil || len(result.Rows) != 1 {
		t.Fatalf("backup lost WAL data: %#v %v", result, err)
	}
	app.db.SetMaxIdleConns(0)
	for range 2 {
		conn, err := app.connection(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = conn.ExecContext(ctx, "ATTACH DATABASE ':memory:' AS other"); err == nil {
			t.Fatal("reopened connection allowed ATTACH")
		}
		conn.Close()
	}
	core, err := OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	if _, err = core.db.ExecContext(ctx, "ATTACH DATABASE ':memory:' AS other"); err != nil {
		t.Fatalf("app limits changed core driver: %v", err)
	}
}

func TestAppDatabaseCancellationAndTransaction(t *testing.T) {
	ctx := context.Background()
	app, err := OpenAppDatabase(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	if err = app.Transaction(ctx, 1, []AppSQLStatement{{SQL: "CREATE TABLE notes(body TEXT)"}, {SQL: "INSERT INTO missing VALUES (1)"}}); err == nil {
		t.Fatal("broken transaction accepted")
	}
	if _, err = app.SQL(ctx, 1, AppSQLStatement{SQL: "SELECT * FROM notes"}, true); err == nil {
		t.Fatal("failed transaction retained table")
	}
	quick, cancel := context.WithTimeout(ctx, 25*time.Millisecond)
	defer cancel()
	_, err = app.SQL(quick, 1, AppSQLStatement{SQL: "WITH RECURSIVE r(v) AS (VALUES(1) UNION ALL SELECT v+1 FROM r) SELECT SUM(v) FROM r"}, true)
	if err == nil {
		t.Fatal("unbounded query did not stop")
	}
	if _, err = app.SQL(ctx, 1, AppSQLStatement{SQL: "SELECT 1 AS alive"}, true); err != nil {
		t.Fatalf("database unusable after cancel: %v", err)
	}
}

func TestAppSQLValidation(t *testing.T) {
	for _, source := range []string{"PRAGMA max_page_count=999999", "/* comment */ PRAGMA user_version=2", "EXPLAIN PRAGMA hard_heap_limit=1", "SELECT 1; ATTACH ':memory:' AS x", "VACUUM INTO 'file'", "SELECT load_extension('file')", "SELECT \"load_extension\"('file')", "SELECT * FROM pragma_user_version", "CREATE VIRTUAL TABLE x USING fts5(a)", "BEGIN", "SELECT 1; SELECT 2", "CREATE TRIGGER x AFTER INSERT ON t BEGIN SELECT 1; END"} {
		if ValidateAppSQL(source) == nil {
			t.Errorf("accepted unsupported SQL %q", source)
		}
	}
	for _, source := range []string{"SELECT 'a; b' AS text; -- trailing comment", "/* comment */ SELECT ? AS value", "CREATE TABLE notes(body TEXT NOT NULL)", "UPDATE notes SET body=? WHERE rowid=?"} {
		if err := ValidateAppSQL(source); err != nil {
			t.Errorf("valid SQL %q: %v", source, err)
		}
	}
}

func TestAppMigrationHistoryRejectsChangedStepsAndSurvivesRestore(t *testing.T) {
	ctx := context.Background()
	directory := t.TempDir()
	app, err := OpenAppDatabase(directory)
	if err != nil {
		t.Fatal(err)
	}
	steps := [][]AppSQLStatement{{{SQL: "CREATE TABLE notes(body TEXT)"}, {SQL: "INSERT INTO notes VALUES(?)", Params: []any{"original"}}}}
	if _, err := app.Migrate(ctx, 1, steps); err != nil {
		t.Fatal(err)
	}
	if err := app.Backup(ctx); err != nil {
		t.Fatal(err)
	}
	if err := app.Close(); err != nil {
		t.Fatal(err)
	}
	app, err = OpenAppDatabase(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	changed := [][]AppSQLStatement{{{SQL: "CREATE TABLE notes(body TEXT)"}, {SQL: "INSERT INTO notes VALUES(?)", Params: []any{"changed"}}}}
	if _, err := app.Migrate(ctx, 1, changed); err == nil || !strings.Contains(err.Error(), "step 1 changed") {
		t.Fatalf("modified migration accepted: %v", err)
	}
	next := append(append([][]AppSQLStatement{}, steps...), []AppSQLStatement{{SQL: "ALTER TABLE notes ADD COLUMN label TEXT"}})
	if _, err := app.Migrate(ctx, 1, next); err != nil {
		t.Fatal(err)
	}
	if err := app.Restore(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := app.Migrate(ctx, app.Generation(), steps); err != nil {
		t.Fatalf("restore did not restore checksums: %v", err)
	}
	// A new branch after recovery can append a different next step.
	next[1] = []AppSQLStatement{{SQL: "ALTER TABLE notes ADD COLUMN tag TEXT"}}
	if _, err := app.Migrate(ctx, app.Generation(), next); err != nil {
		t.Fatal(err)
	}
}

func TestAppMigrationRejectsNegativeAndUntrackedVersions(t *testing.T) {
	for _, version := range []int{-1, 1} {
		t.Run(fmt.Sprint(version), func(t *testing.T) {
			app, err := OpenAppDatabase(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			defer app.Close()
			if _, err := app.db.Exec(fmt.Sprintf("PRAGMA user_version=%d", version)); err != nil {
				t.Fatal(err)
			}
			if _, err := app.Migrate(context.Background(), 1, [][]AppSQLStatement{{}}); err == nil {
				t.Fatal("unverifiable version accepted")
			}
		})
	}
}

func TestAppSQLLiteralValuesAndReservedMetadata(t *testing.T) {
	app, err := OpenAppDatabase(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	for _, source := range []string{
		"SELECT 'trigger' AS question WHERE 'trigger'='trigger'", "SELECT 'ATTACH' AS word", "SELECT 'vacuum; -- trigger' AS word",
	} {
		if _, err := app.SQL(context.Background(), 1, AppSQLStatement{SQL: source}, true); err != nil {
			t.Fatalf("literal rejected: %s: %v", source, err)
		}
	}
	for _, source := range []string{
		"DROP TABLE _cove_migrations", `DELETE FROM "_cove_migrations"`, "DELETE FROM '_cove_migrations'", "SELECT * FROM [_cove_migrations]", "UPDATE `_cove_migrations` SET digest='x'",
	} {
		if err := ValidateAppSQL(source); err == nil {
			t.Fatalf("reserved metadata exposed: %s", source)
		}
	}
}
