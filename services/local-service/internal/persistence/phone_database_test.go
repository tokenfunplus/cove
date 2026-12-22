package persistence

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func phoneSQLFixture(t *testing.T) (*AppDatabase, [][]AppSQLStatement) {
	t.Helper()
	app, err := OpenAppDatabase(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { app.Close() })
	steps := [][]AppSQLStatement{
		{{SQL: "CREATE TABLE notes(id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT UNIQUE)"}},
		{{SQL: "INSERT INTO notes(body) VALUES(?)", Params: []any{"original"}}},
	}
	if _, err := app.Migrate(t.Context(), 1, steps); err != nil {
		t.Fatal(err)
	}
	return app, steps
}

func TestPhoneSQLRoundTrip(t *testing.T) {
	app, _ := phoneSQLFixture(t)
	ctx := t.Context()
	const body = "note \u30c6\u30b9\u30c8\x00 tail"
	got, err := app.PhoneSQL(ctx, 1, true, "sql.execute", []AppSQLStatement{{SQL: "INSERT INTO notes(body) VALUES(?)", Params: []any{body}}})
	if err != nil || got.LastInsertID != 2 || got.Changes != 1 {
		t.Fatalf("insert: %#v %v", got, err)
	}
	got, err = app.PhoneSQL(ctx, 1, true, "sql.query", []AppSQLStatement{{
		SQL:    "SELECT body, ? AS number, ? AS flag, ? AS score, ? AS extra, json_extract(?, '$.n') AS n FROM notes WHERE id=?;",
		Params: []any{json.Number("5"), true, 2.25, nil, `{"n":3}`, 2},
	}})
	if err != nil || len(got.Rows) != 1 {
		t.Fatalf("query: %#v %v", got, err)
	}
	row := got.Rows[0]
	if row["body"] != body || row["number"] != int64(5) || row["flag"] != int64(1) || row["score"] != 2.25 || row["extra"] != nil || row["n"] != int64(3) {
		t.Fatalf("bad fields: %#v", row)
	}
	got, err = app.PhoneSQL(ctx, 1, true, "sql.query", []AppSQLStatement{{SQL: "SELECT count(*) AS n FROM notes"}})
	if err != nil || len(got.Rows) != 1 || got.Rows[0]["n"] != int64(2) {
		t.Fatalf("count: %#v %v", got, err)
	}
	got, err = app.PhoneSQL(ctx, 1, true, "sql.execute", []AppSQLStatement{{
		SQL:    "INSERT INTO notes(id,body) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
		Params: []any{1, "upsert"},
	}})
	if err != nil || got.Changes != 1 {
		t.Fatalf("upsert: %#v %v", got, err)
	}
	if _, err := app.PhoneSQL(ctx, 1, true, "sql.transaction", []AppSQLStatement{
		{SQL: "UPDATE notes SET body=? WHERE id=?", Params: []any{"updated", 1}},
		{SQL: "DELETE FROM notes WHERE id=2"},
	}); err != nil {
		t.Fatal(err)
	}
	got, err = app.SQL(ctx, 1, AppSQLStatement{SQL: "SELECT * FROM notes"}, true)
	if err != nil || len(got.Rows) != 1 || got.Rows[0]["body"] != "updated" {
		t.Fatalf("desktop view: %#v %v", got, err)
	}
}

func TestPhoneSQLForeignKeysAndWAL(t *testing.T) {
	app, _ := phoneSQLFixture(t)
	ctx := t.Context()
	if _, err := app.db.ExecContext(ctx, "PRAGMA journal_mode=WAL; CREATE TABLE labels(note_id INTEGER REFERENCES notes(id))"); err != nil {
		t.Fatal(err)
	}
	if _, err := app.PhoneSQL(ctx, 1, true, "sql.execute", []AppSQLStatement{{SQL: "INSERT INTO labels VALUES (20)"}}); err == nil {
		t.Fatal("accepted a missing parent key")
	}
	if _, err := app.PhoneSQL(ctx, 1, true, "sql.execute", []AppSQLStatement{{SQL: "INSERT INTO labels VALUES (1)"}}); err != nil {
		t.Fatal(err)
	}
	got, err := app.PhoneSQL(ctx, 1, true, "sql.query", []AppSQLStatement{{SQL: "SELECT body FROM labels JOIN notes ON notes.id=labels.note_id"}})
	if err != nil || len(got.Rows) != 1 || got.Rows[0]["body"] != "original" {
		t.Fatalf("read WAL: %#v %v", got, err)
	}
}

func TestPhoneSQLDisallowsUnsupportedOperations(t *testing.T) {
	app, _ := phoneSQLFixture(t)
	ctx := t.Context()
	for _, test := range []struct{ method, sql string }{
		{"sql.migrate", "SELECT 1"},
		{"sql.query", "DELETE FROM notes RETURNING id"},
		{"sql.query", "WITH ids AS (SELECT id FROM notes) DELETE FROM notes WHERE id IN ids"},
		{"sql.query", "SELECT * FROM sqlite_schema"},
		{"sql.query", "SELECT * FROM sqlite_master"},
		{"sql.query", "SELECT count(*) FROM sqlite_master"},
		{"sql.query", "SELECT count(*) FROM sqlite_sequence"},
		{"sql.query", `SELECT * FROM main."SQLITE_SEQUENCE"`},
		{"sql.query", "SELECT * FROM _cove_migrations"},
		{"sql.query", "SELECT sqlite_version()"},
		{"sql.query", "SELECT * FROM pragma_database_list"},
		{"sql.query", "SELECT * FROM json_each('[1]')"},
		{"sql.query", "SELECT randomblob(1)"},
		{"sql.query", "SELECT 1; SELECT 2"},
		{"sql.query", "SELECT 1\x00"},
		{"sql.query", "SELECT ?"},
		{"sql.execute", "SELECT 1"},
		{"sql.execute", "DELETE FROM notes RETURNING *"},
		{"sql.execute", "CREATE TABLE other(value TEXT)"},
		{"sql.execute", "DROP TABLE notes"},
		{"sql.execute", "ALTER TABLE notes ADD COLUMN extra"},
		{"sql.execute", "UPDATE sqlite_sequence SET seq=1"},
		{"sql.execute", "PRAGMA user_version=16"},
		{"sql.execute", "ATTACH DATABASE ':memory:' AS extra"},
		{"sql.transaction", "COMMIT"},
		{"sql.transaction", "SELECT * FROM notes"},
	} {
		if _, err := app.PhoneSQL(ctx, 1, true, test.method, []AppSQLStatement{{SQL: test.sql}}); err == nil {
			t.Errorf("allowed %s with %q", test.method, test.sql)
		}
	}
	for _, stmts := range [][]AppSQLStatement{
		{{SQL: "DELETE FROM notes"}, {SQL: "DROP TABLE notes"}},
		{{SQL: "UPDATE notes SET body='changed'"}, {SQL: "INSERT INTO notes(body) VALUES ('changed')"}},
	} {
		if _, err := app.PhoneSQL(ctx, 1, true, "sql.transaction", stmts); err == nil {
			t.Error("bad transaction committed")
		}
	}
	got, err := app.PhoneSQL(ctx, 1, true, "sql.query", []AppSQLStatement{{SQL: "SELECT body FROM notes"}})
	if err != nil || len(got.Rows) != 1 || got.Rows[0]["body"] != "original" {
		t.Fatalf("failed request changed the database: %#v %v", got, err)
	}
}

func TestPhoneSQLDoesNotTrustStoredViewsOrTriggers(t *testing.T) {
	app, steps := phoneSQLFixture(t)
	ctx := t.Context()
	_, err := app.db.ExecContext(ctx, "CREATE VIEW indirect AS SELECT digest FROM _cove_migrations; CREATE TRIGGER indirect_write AFTER DELETE ON notes BEGIN DELETE FROM _cove_migrations; END")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := app.PhoneSQL(ctx, 1, true, "sql.query", []AppSQLStatement{{SQL: "SELECT * FROM indirect"}}); err == nil {
		t.Fatal("read a stored view")
	}
	if _, err := app.PhoneSQL(ctx, 1, true, "sql.execute", []AppSQLStatement{{SQL: "DELETE FROM notes"}}); err == nil {
		t.Fatal("ran a stored trigger")
	}
	if _, err := app.VerifyPhoneSchema(ctx, 1, steps); err != nil {
		t.Fatal(err)
	}
}

func TestVerifyPhoneSchema(t *testing.T) {
	app, steps := phoneSQLFixture(t)
	ctx := t.Context()
	if version, err := app.VerifyPhoneSchema(ctx, 1, steps); err != nil || version != 2 {
		t.Fatalf("valid schema: %d %v", version, err)
	}
	for _, bad := range [][][]AppSQLStatement{
		nil, steps[:1],
		append(steps, []AppSQLStatement{{SQL: "DROP TABLE notes"}}),
		{steps[0], {{SQL: steps[1][0].SQL, Params: []any{"different"}}}},
	} {
		if _, err := app.VerifyPhoneSchema(ctx, 1, bad); err == nil {
			t.Fatal("accepted mismatched schema")
		}
	}
	if _, err := app.Migrate(ctx, 1, steps); err != nil {
		t.Fatal(err)
	}
	if _, err := app.db.ExecContext(ctx, "DELETE FROM _cove_migrations WHERE version=1"); err != nil {
		t.Fatal(err)
	}
	if _, err := app.VerifyPhoneSchema(ctx, 1, steps); err == nil {
		t.Fatal("accepted incomplete migration history")
	}
	fresh, err := OpenAppDatabase(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer fresh.Close()
	if _, err := fresh.VerifyPhoneSchema(ctx, 1, nil); err == nil {
		t.Fatal("accepted uninitialized app")
	}
	var tables int
	if err := fresh.db.QueryRowContext(ctx, "SELECT count(*) FROM sqlite_master").Scan(&tables); err != nil || tables != 0 {
		t.Fatalf("phone created schema: %d %v", tables, err)
	}
}

func TestPhoneSQLBudgetsAndLifetime(t *testing.T) {
	app, steps := phoneSQLFixture(t)
	statement := []AppSQLStatement{{SQL: "SELECT 1"}}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := app.PhoneSQL(ctx, 1, true, "sql.query", statement); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancellation: %v", err)
	}
	ctx = t.Context()
	if _, err := app.db.ExecContext(ctx, "CREATE TABLE digits(n INTEGER); INSERT INTO digits VALUES(1),(2),(3),(4),(5),(6),(7),(8),(9)"); err != nil {
		t.Fatal(err)
	}
	got, err := app.PhoneSQL(ctx, 1, true, "sql.query", []AppSQLStatement{{SQL: "SELECT count(*) AS n FROM digits a,digits b,digits c"}})
	if err != nil || len(got.Rows) != 1 || got.Rows[0]["n"] != int64(729) {
		t.Fatalf("bounded aggregate: %#v %v", got, err)
	}
	for _, stmt := range []AppSQLStatement{
		{SQL: "SELECT ? AS text", Params: []any{strings.Repeat("a", appResultBytes)}},
		{SQL: "SELECT ? AS a, ? AS b", Params: []any{strings.Repeat("a", appResultBytes/2), strings.Repeat("b", appResultBytes/2)}},
		{SQL: "SELECT ? AS text", Params: []any{strings.Repeat("<", appResultBytes/4)}},
		{SQL: "SELECT ? AS value", Params: []any{[]int{1}}},
		{SQL: "SELECT 1 FROM digits a,digits b,digits c"},
		{SQL: "SELECT count(*) FROM digits a,digits b,digits c,digits d,digits e,digits f,digits g,digits h"},
	} {
		if _, err := app.PhoneSQL(ctx, 1, true, "sql.query", []AppSQLStatement{stmt}); err == nil {
			t.Fatalf("allowed over-budget query %q", stmt.SQL)
		}
	}
	if _, err := app.PhoneSQL(ctx, 1, true, "sql.query", append(statement, statement...)); err == nil {
		t.Fatal("accepted two queries")
	}
	if _, err := app.PhoneSQL(ctx, 1, true, "sql.query", statement); err != nil {
		t.Fatalf("budget carried over: %v", err)
	}
	app.Invalidate()
	if _, err := app.PhoneSQL(ctx, 1, true, "sql.query", statement); !errors.Is(err, ErrAppGeneration) {
		t.Fatalf("stale generation: %v", err)
	}
	if _, err := app.VerifyPhoneSchema(ctx, 1, steps); !errors.Is(err, ErrAppGeneration) {
		t.Fatalf("stale schema: %v", err)
	}
	app.Close()
	if _, err := app.PhoneSQL(ctx, 2, true, "sql.query", statement); err == nil {
		t.Fatal("reopened closed database")
	}
}

func TestAppDataVersionTracksPhoneAndDesktopCommits(t *testing.T) {
	app, _ := phoneSQLFixture(t)
	ctx := t.Context()
	token := func() string {
		v, err := app.DataVersion(ctx, 1)
		if err != nil || v == "" {
			t.Fatal("missing data version", err)
		}
		return v
	}
	if _, err := app.SQL(ctx, 1, AppSQLStatement{SQL: "CREATE TEMP TABLE scratch(x TEXT)"}, false); err != nil {
		t.Fatal(err)
	}
	first := token()
	if _, err := app.SQL(ctx, 1, AppSQLStatement{SQL: "SELECT x FROM scratch"}, true); err != nil {
		t.Fatal("observer displaced SQL worker", err)
	}
	if _, err := app.PhoneSQL(ctx, 1, true, "sql.query", []AppSQLStatement{{SQL: "SELECT body FROM notes"}}); err != nil {
		t.Fatal(err)
	}
	if token() != first {
		t.Fatal("read changed token")
	}
	replace := []AppSQLStatement{{SQL: "DELETE FROM notes WHERE id=1"}, {SQL: "INSERT INTO notes(id,body) VALUES(1,'changed')"}}
	if _, err := app.PhoneSQL(ctx, 1, true, "sql.transaction", replace); err != nil {
		t.Fatal(err)
	}
	second := token()
	if first == second {
		t.Fatal("replacement with same count and rowid went unnoticed")
	}
	if err := app.Transaction(ctx, 1, []AppSQLStatement{{SQL: "UPDATE notes SET body='desktop'"}}); err != nil {
		t.Fatal(err)
	}
	third := token()
	if second == third {
		t.Fatal("desktop commit went unnoticed")
	}
	if err := app.Transaction(ctx, 1, []AppSQLStatement{{SQL: "DELETE FROM notes"}, {SQL: "DELETE FROM missing_table"}}); err == nil || third != token() {
		t.Fatal("rollback advanced token")
	}
	app.Invalidate()
	if _, err := app.DataVersion(ctx, 1); !errors.Is(err, ErrAppGeneration) {
		t.Fatal("stale copy returned version")
	}
}

func TestPhoneEditAtomicDeleteDenial(t *testing.T) {
	app, _ := phoneSQLFixture(t)
	batch := []AppSQLStatement{{SQL: "INSERT INTO notes(body) VALUES('partial')"}, {SQL: "DELETE FROM notes"}}
	if _, err := app.PhoneSQL(t.Context(), 1, false, "sql.transaction", batch); err == nil {
		t.Fatal("edit allowed delete")
	}
	got, err := app.PhoneSQL(t.Context(), 1, false, "sql.query", []AppSQLStatement{{SQL: "SELECT body FROM notes"}})
	if err != nil || len(got.Rows) != 1 || got.Rows[0]["body"] != "original" {
		t.Fatal("partial transaction persisted")
	}
	if _, err = app.PhoneSQL(t.Context(), 1, true, "sql.execute", batch[1:]); err != nil {
		t.Fatal(err)
	}
}
