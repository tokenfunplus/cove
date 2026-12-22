package persistence

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"time"
)

var errPhoneSchema = errors.New("open the app on your Mac to initialize or update its data")
var errPhoneSQL = errors.New("the app database rejected this phone request")

// The desktop batch validator limits SQL text. Count bound data against the
// same budget before normalizing or hashing a request from the phone.
func validatePhoneBatch(statements []AppSQLStatement, remaining *int) error {
	if len(statements) > 64 {
		return errPhoneSQL
	}
	for _, stmt := range statements {
		*remaining -= len(stmt.SQL)
		if *remaining < 0 || strings.IndexByte(stmt.SQL, 0) >= 0 || len(stmt.Params) > 1024 {
			return errPhoneSQL
		}
		for _, param := range stmt.Params {
			switch v := param.(type) {
			case string:
				*remaining -= len(v)
			case json.Number:
				*remaining -= len(v)
			default:
				*remaining -= 8
			}
			if *remaining < 0 {
				return errPhoneSQL
			}
		}
	}
	return validateAppBatch(statements)
}

// VerifyPhoneSchema acknowledges the SDK's startup migration only if the Mac
// has already applied exactly those steps. Never prepare phone migration SQL.
func (app *AppDatabase) VerifyPhoneSchema(ctx context.Context, generation uint64, steps [][]AppSQLStatement) (int, error) {
	if len(steps) > 64 {
		return 0, errPhoneSchema
	}
	remaining := appResultBytes
	digests := make([]string, len(steps))
	for i, step := range steps {
		if err := validatePhoneBatch(step, &remaining); err != nil {
			return 0, errPhoneSchema
		}
		digest, err := migrationDigest(step)
		if err != nil {
			return 0, errPhoneSchema
		}
		digests[i] = digest
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	app.mu.Lock()
	defer app.mu.Unlock()
	if generation != app.generation {
		return 0, ErrAppGeneration
	}
	conn, err := app.connection(ctx)
	if err != nil {
		return 0, errPhoneSchema
	}
	defer conn.Close()
	var version int
	if err = conn.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil || version != len(steps) {
		return 0, errPhoneSchema
	}
	rows, err := conn.QueryContext(ctx, "SELECT version, digest FROM _cove_migrations ORDER BY version LIMIT 65")
	if err != nil {
		return 0, errPhoneSchema
	}
	defer rows.Close()
	for i, expected := range digests {
		var step int
		var digest string
		if !rows.Next() || rows.Scan(&step, &digest) != nil || step != i+1 || digest != expected {
			return 0, errPhoneSchema
		}
	}
	if rows.Next() || rows.Err() != nil {
		return 0, errPhoneSchema
	}
	return version, nil
}

// PhoneSQL receives a session-bound, ready instance under BrowserApps.Changes.
// Phone statements must never use the trusted desktop SQL execution path.
func (app *AppDatabase) PhoneSQL(ctx context.Context, generation uint64, allowDelete bool, method string, statements []AppSQLStatement) (AppSQLResult, error) {
	switch method {
	case "sql.query", "sql.execute":
		if len(statements) != 1 {
			return AppSQLResult{}, errPhoneSQL
		}
	case "sql.transaction":
		if len(statements) == 0 {
			return AppSQLResult{}, errPhoneSQL
		}
	default:
		return AppSQLResult{}, errPhoneSQL
	}
	remaining := appResultBytes
	if err := validatePhoneBatch(statements, &remaining); err != nil {
		return AppSQLResult{}, errPhoneSQL
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	app.mu.Lock()
	defer app.mu.Unlock()
	if generation != app.generation {
		return AppSQLResult{}, ErrAppGeneration
	}
	if err := ctx.Err(); err != nil {
		return AppSQLResult{}, err
	}

	// Consult the live store to reject closed instances and compute the same
	// page quota for a separate, short-lived, authorizer-protected connection.
	conn, err := app.connection(ctx)
	if err != nil {
		return AppSQLResult{}, errPhoneSQL
	}
	defer conn.Close()
	var pageSize int
	if err := conn.QueryRowContext(ctx, "PRAGMA page_size").Scan(&pageSize); err != nil || pageSize <= 0 || pageSize > appDatabaseBytes {
		return AppSQLResult{}, errPhoneSQL
	}
	// macOS can route a trusted parent directory through /var or /tmp.
	// Resolve those aliases while keeping NOFOLLOW on the database file.
	directory, err := filepath.EvalSymlinks(app.directory)
	if err != nil {
		return AppSQLResult{}, errPhoneSQL
	}
	// SQLite can replace a conflicting row without a DELETE statement.
	// Restrict edit-only sessions to schemas and statements without that policy.
	if method != "sql.query" && !allowDelete {
		var replaces bool
		if err := conn.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND instr(upper(sql),'REPLACE')>0)").Scan(&replaces); err != nil || replaces {
			return AppSQLResult{}, errPhoneSQL
		}
		for _, stmt := range statements {
			if strings.Contains(strings.ToUpper(stmt.SQL), "REPLACE") {
				return AppSQLResult{}, errPhoneSQL
			}
		}
	}
	db := newPhoneSQLite(ctx)
	db.allowDelete = allowDelete
	defer db.close()
	query := method == "sql.query"
	if err := db.open(filepath.Join(directory, "data.sqlite"), appDatabaseBytes/pageSize, query); err != nil {
		return AppSQLResult{}, err
	}
	var result AppSQLResult
	for _, stmt := range statements {
		if err := ctx.Err(); err != nil {
			return AppSQLResult{}, err
		}
		current, err := db.run(stmt, query)
		if err != nil {
			return AppSQLResult{}, err
		}
		result = current
	}
	if err := ctx.Err(); err != nil {
		return AppSQLResult{}, err
	}
	if !query {
		if err := db.commit(); err != nil {
			return AppSQLResult{}, err
		}
	}
	return result, nil
}
