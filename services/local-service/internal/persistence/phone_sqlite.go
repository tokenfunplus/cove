package persistence

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"sync"
	"unsafe"

	"modernc.org/libc"
	sqlite "modernc.org/sqlite/lib"
)

// The pinned database/sql driver does not expose sqlite3_set_authorizer.
// Own one native connection per request so no phone statement, callback or
// transaction can escape into the desktop connection pool.
type phoneSQLite struct {
	allowDelete bool
	tls         *libc.TLS
	handle      uintptr
	ctx         context.Context
	remaining   int
}

var phoneProgressOwners sync.Map // *libc.TLS -> *phoneSQLite, only while open

func newPhoneSQLite(ctx context.Context) *phoneSQLite {
	return &phoneSQLite{tls: libc.NewTLS(), ctx: ctx, remaining: 2000}
}

// Match modernc.org/sqlite's cFuncPointer ABI. Only pass static, top-level
// functions. No Go object address or closure is retained in SQLite memory.
func phoneCallback[T any](f T) uintptr {
	return *(*uintptr)(unsafe.Pointer(&struct{ f T }{f}))
}

func phoneProgress(tls *libc.TLS, _ uintptr) int32 {
	owner, ok := phoneProgressOwners.Load(tls)
	if !ok {
		return 1
	}
	db := owner.(*phoneSQLite)
	db.remaining--
	if db.remaining <= 0 || db.ctx.Err() != nil {
		return 1
	}
	return 0
}

func phoneAuthorize(_ *libc.TLS, write uintptr, op int32, first, second, schema, source uintptr) int32 {
	// An indirect operation from an installed trigger or view is outside
	// the request's scope, including in a database imported on the Mac.
	if source != 0 {
		return sqlite.SQLITE_DENY
	}
	switch op {
	case sqlite.SQLITE_SELECT:
		return sqlite.SQLITE_OK
	case sqlite.SQLITE_READ, sqlite.SQLITE_UPDATE, sqlite.SQLITE_DELETE, sqlite.SQLITE_INSERT:
		if op == sqlite.SQLITE_DELETE && write != 2 {
			return sqlite.SQLITE_DENY
		}
		if op != sqlite.SQLITE_READ && write == 0 {
			return sqlite.SQLITE_DENY
		}
		table := strings.ToLower(libc.GoString(first))
		if table == "" || strings.HasPrefix(table, "sqlite_") || strings.HasPrefix(table, "_cove_") || strings.HasPrefix(table, "pragma_") {
			return sqlite.SQLITE_DENY
		}
		// For COUNT(*) and other reads without a column, SQLite passes the
		// qualifier as written. No attached or temporary tables are allowed.
		if libc.GoString(schema) == "main" || (op == sqlite.SQLITE_READ && schema == 0 && libc.GoString(second) == "") {
			return sqlite.SQLITE_OK
		}
	case sqlite.SQLITE_FUNCTION:
		switch strings.ToLower(libc.GoString(second)) {
		case "abs", "avg", "char", "coalesce", "concat", "concat_ws", "count", "date", "datetime", "glob", "group_concat",
			"ifnull", "iif", "instr", "julianday", "length", "like", "lower", "ltrim", "max", "min", "nullif", "replace",
			"round", "rtrim", "strftime", "substr", "substring", "sum", "time", "total", "trim", "typeof", "unicode", "unixepoch", "upper",
			"json", "json_array", "json_array_length", "json_extract", "json_insert", "json_object", "json_patch",
			"json_quote", "json_remove", "json_replace", "json_set", "json_type", "json_valid", "->", "->>":
			return sqlite.SQLITE_OK
		}
	}
	return sqlite.SQLITE_DENY
}

func (db *phoneSQLite) open(path string, maxPages int, query bool) error {
	tls := db.tls
	name, err := libc.CString(path)
	if err != nil {
		return errPhoneSQL
	}
	defer libc.Xfree(tls, name)
	out := tls.Alloc(8)
	defer tls.Free(8)
	flags := int32(sqlite.SQLITE_OPEN_READWRITE)
	if query {
		flags = sqlite.SQLITE_OPEN_READONLY
	}
	rc := sqlite.Xsqlite3_open_v2(tls, name, out, flags|sqlite.SQLITE_OPEN_NOFOLLOW|sqlite.SQLITE_OPEN_PRIVATECACHE, 0)
	db.handle = libc.AtomicLoadPUintptr(out)
	if rc != sqlite.SQLITE_OK || db.handle == 0 {
		return errPhoneSQL
	}
	for _, limit := range []struct{ id, value int32 }{
		{sqlite.SQLITE_LIMIT_ATTACHED, 0}, {sqlite.SQLITE_LIMIT_LENGTH, 1 << 20},
		{sqlite.SQLITE_LIMIT_SQL_LENGTH, appStatementBytes}, {sqlite.SQLITE_LIMIT_COLUMN, 128},
		{sqlite.SQLITE_LIMIT_VARIABLE_NUMBER, 1024}, {sqlite.SQLITE_LIMIT_EXPR_DEPTH, 64},
		{sqlite.SQLITE_LIMIT_COMPOUND_SELECT, 16}, {sqlite.SQLITE_LIMIT_VDBE_OP, 16384},
		{sqlite.SQLITE_LIMIT_LIKE_PATTERN_LENGTH, 1024}, {sqlite.SQLITE_LIMIT_WORKER_THREADS, 0},
	} {
		sqlite.Xsqlite3_limit(tls, db.handle, limit.id, limit.value)
		if n := sqlite.Xsqlite3_limit(tls, db.handle, limit.id, -1); n < 0 || n > limit.value {
			return errPhoneSQL
		}
	}
	if err := db.hostSQL("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON"); err != nil {
		return err
	}
	var write uintptr
	if !query {
		write = 1
		if db.allowDelete {
			write = 2
		}
		if sqlite.Xsqlite3_db_readonly(tls, db.handle, 0) != 0 {
			return errPhoneSQL
		}
		// All writes, even a single execute, remain rollbackable until the
		// whole request has succeeded and its context is still active.
		if err := db.hostSQL(fmt.Sprintf("PRAGMA max_page_count=%d; BEGIN IMMEDIATE", maxPages)); err != nil {
			return err
		}
	}
	if sqlite.Xsqlite3_set_authorizer(tls, db.handle, phoneCallback(phoneAuthorize), write) != sqlite.SQLITE_OK {
		return errPhoneSQL
	}
	phoneProgressOwners.Store(tls, db)
	sqlite.Xsqlite3_progress_handler(tls, db.handle, 1000, phoneCallback(phoneProgress), 0)
	return nil
}

// Only host constants and the host-calculated page quota enter sqlite3_exec.
func (db *phoneSQLite) hostSQL(statement string) error {
	source, err := libc.CString(statement)
	if err != nil {
		return errPhoneSQL
	}
	defer libc.Xfree(db.tls, source)
	if sqlite.Xsqlite3_exec(db.tls, db.handle, source, 0, 0, 0) != sqlite.SQLITE_OK {
		return errPhoneSQL
	}
	return nil
}

func (db *phoneSQLite) commit() error {
	// All prepared statements have been finalized. Only Cove may commit.
	if sqlite.Xsqlite3_set_authorizer(db.tls, db.handle, 0, 0) != sqlite.SQLITE_OK {
		return errPhoneSQL
	}
	return db.hostSQL("COMMIT")
}

func (db *phoneSQLite) close() {
	if db.handle != 0 {
		// Closing with no outstanding statements rolls back unfinished writes.
		sqlite.Xsqlite3_close_v2(db.tls, db.handle)
	}
	phoneProgressOwners.Delete(db.tls)
	db.tls.Close()
}

func (db *phoneSQLite) run(statement AppSQLStatement, query bool) (AppSQLResult, error) {
	tls := db.tls
	text, err := libc.CString(statement.SQL)
	if err != nil {
		return AppSQLResult{}, errPhoneSQL
	}
	defer libc.Xfree(tls, text)
	out := tls.Alloc(16)
	defer tls.Free(16)
	if sqlite.Xsqlite3_prepare_v3(tls, db.handle, text, -1, sqlite.SQLITE_PREPARE_NO_VTAB, out, out+8) != sqlite.SQLITE_OK {
		return AppSQLResult{}, errPhoneSQL
	}
	stmt := libc.AtomicLoadPUintptr(out)
	if stmt == 0 {
		return AppSQLResult{}, errPhoneSQL
	}
	defer sqlite.Xsqlite3_finalize(tls, stmt)
	tail := libc.GoString(libc.AtomicLoadPUintptr(out + 8))
	if strings.TrimSpace(tail) != "" || (sqlite.Xsqlite3_stmt_readonly(tls, stmt) != 0) != query ||
		(sqlite.Xsqlite3_column_count(tls, stmt) > 0) != query ||
		int(sqlite.Xsqlite3_bind_parameter_count(tls, stmt)) != len(statement.Params) {
		return AppSQLResult{}, errPhoneSQL
	}
	params, err := normalizeAppParams(statement.Params)
	if err != nil {
		return AppSQLResult{}, errPhoneSQL
	}
	for i, v := range params {
		if db.bind(stmt, int32(i+1), v) != sqlite.SQLITE_OK {
			return AppSQLResult{}, errPhoneSQL
		}
	}
	if query {
		return db.rows(stmt)
	}
	if sqlite.Xsqlite3_step(tls, stmt) != sqlite.SQLITE_DONE {
		return AppSQLResult{}, errPhoneSQL
	}
	return AppSQLResult{Changes: sqlite.Xsqlite3_changes64(tls, db.handle), LastInsertID: sqlite.Xsqlite3_last_insert_rowid(tls, db.handle)}, nil
}

func (db *phoneSQLite) bind(stmt uintptr, index int32, value any) int32 {
	tls := db.tls
	switch v := value.(type) {
	case nil:
		return sqlite.Xsqlite3_bind_null(tls, stmt, index)
	case bool:
		return sqlite.Xsqlite3_bind_int(tls, stmt, index, libc.Bool32(v))
	case int:
		return sqlite.Xsqlite3_bind_int64(tls, stmt, index, int64(v))
	case int64:
		return sqlite.Xsqlite3_bind_int64(tls, stmt, index, v)
	case float64:
		if !math.IsNaN(v) && !math.IsInf(v, 0) {
			return sqlite.Xsqlite3_bind_double(tls, stmt, index, v)
		}
	case string:
		if len(v) > appResultBytes {
			return sqlite.SQLITE_TOOBIG
		}
		text, err := libc.CString(v)
		if err != nil {
			return sqlite.SQLITE_NOMEM
		}
		defer libc.Xfree(tls, text)
		// SQLITE_TRANSIENT copies the bytes before the temporary buffer is freed.
		return sqlite.Xsqlite3_bind_text(tls, stmt, index, text, int32(len(v)), ^uintptr(0))
	}
	return sqlite.SQLITE_MISMATCH
}

func (db *phoneSQLite) rows(stmt uintptr) (AppSQLResult, error) {
	tls := db.tls
	names := make([]string, sqlite.Xsqlite3_column_count(tls, stmt))
	for i := range names {
		names[i] = libc.GoString(sqlite.Xsqlite3_column_name(tls, stmt, int32(i)))
	}
	result := AppSQLResult{Rows: []map[string]any{}}
	remaining := appResultBytes
	for {
		switch sqlite.Xsqlite3_step(tls, stmt) {
		case sqlite.SQLITE_DONE:
			return result, nil
		case sqlite.SQLITE_ROW:
		default:
			return AppSQLResult{}, errPhoneSQL
		}
		if len(result.Rows) >= 500 {
			return AppSQLResult{}, errPhoneSQL
		}
		row := make(map[string]any, len(names))
		bytesLeft := remaining
		for i, name := range names {
			col := int32(i)
			switch sqlite.Xsqlite3_column_type(tls, stmt, col) {
			case sqlite.SQLITE_NULL:
				row[name] = nil
			case sqlite.SQLITE_INTEGER:
				row[name] = sqlite.Xsqlite3_column_int64(tls, stmt, col)
			case sqlite.SQLITE_FLOAT:
				row[name] = sqlite.Xsqlite3_column_double(tls, stmt, col)
			case sqlite.SQLITE_TEXT:
				data := sqlite.Xsqlite3_column_text(tls, stmt, col)
				n := int(sqlite.Xsqlite3_column_bytes(tls, stmt, col))
				bytesLeft -= n
				if data == 0 || bytesLeft < 0 {
					return AppSQLResult{}, errPhoneSQL
				}
				row[name] = string(libc.GoBytes(data, n))
			default:
				return AppSQLResult{}, errPhoneSQL
			}
		}
		encoded, err := json.Marshal(row)
		if err != nil || len(encoded) > remaining {
			return AppSQLResult{}, errPhoneSQL
		}
		remaining -= len(encoded)
		result.Rows = append(result.Rows, row)
	}
}
