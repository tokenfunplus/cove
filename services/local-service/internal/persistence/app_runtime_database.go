package persistence

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"
)

const appDatabaseBytes = 16 << 20
const appStatementBytes = 64 << 10
const appResultBytes = 256 << 10

var ErrAppGeneration = errors.New("the app data changed; refresh this page")
var appDriverOnce sync.Once

// AppDatabase owns one installed copy or developer preview, independently of
// the core Chat store. Reserved migration metadata travels with its backups.
type AppDatabase struct {
	mu         sync.Mutex
	db         *sql.DB
	directory  string
	generation uint64
	observerDB *sql.DB
	observer   *sql.Conn
	epoch      string
	closed     bool
	uploads    [2]*appMediaWriter
}

type AppSQLStatement struct {
	SQL    string `json:"sql"`
	Params []any  `json:"params,omitempty"`
}

type AppSQLResult struct {
	Rows         []map[string]any `json:"rows,omitempty"`
	Changes      int64            `json:"changes"`
	LastInsertID int64            `json:"lastInsertId"`
}

func OpenAppDatabase(directory string) (*AppDatabase, error) {
	if err := os.MkdirAll(directory, 0700); err != nil {
		return nil, err
	}
	clearInterruptedPhotos(directory)
	appDriverOnce.Do(func() { sql.Register("cove-app-sqlite", &sqlite.Driver{}) })
	db, err := sql.Open("cove-app-sqlite", filepath.Join(directory, "data.sqlite"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	app := &AppDatabase{db: db, directory: directory, generation: 1}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	conn, err := app.connection(ctx)
	if err != nil {
		db.Close()
		return nil, err
	}
	conn.Close()
	// A dedicated pool leaves the worker's TEMP tables and local state intact.
	app.observerDB, err = sql.Open("cove-app-sqlite", filepath.Join(directory, "data.sqlite"))
	if err != nil {
		db.Close()
		return nil, err
	}
	app.observerDB.SetMaxOpenConns(1)
	return app, nil
}

func (app *AppDatabase) Close() error {
	app.mu.Lock()
	defer app.mu.Unlock()
	app.closed = true
	app.discardUploads()
	if app.observer != nil {
		app.observer.Close()
		app.observer = nil
	}
	return errors.Join(app.observerDB.Close(), app.db.Close())
}

// DataVersion is only comparable within one running copy. SQLite reports
// commits by other connections, so keep one observer out of the worker pool.
// Rotating the prefix on reconnection prevents equal counters hiding writes.
func (app *AppDatabase) DataVersion(ctx context.Context, generation uint64) (string, error) {
	app.mu.Lock()
	defer app.mu.Unlock()
	if generation != app.generation {
		return "", ErrAppGeneration
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	if app.observer == nil {
		conn, err := appConnection(ctx, app.observerDB)
		if err != nil {
			return "", err
		}
		app.observer = conn
		app.epoch = rand.Text()
	}
	var version int64
	if err := app.observer.QueryRowContext(ctx, "PRAGMA data_version").Scan(&version); err != nil {
		app.observer.Close()
		app.observer = nil
		return "", err
	}
	return fmt.Sprintf("%s-%d-%d", app.epoch, generation, version), nil
}

func (app *AppDatabase) Generation() uint64 {
	app.mu.Lock()
	defer app.mu.Unlock()
	return app.generation
}

// Every acquired connection is initialized, including replacements made by sql.DB.
func (app *AppDatabase) connection(ctx context.Context) (*sql.Conn, error) {
	return appConnection(ctx, app.db)
}

func appConnection(ctx context.Context, db *sql.DB) (*sql.Conn, error) {
	conn, err := db.Conn(ctx)
	if err != nil {
		return nil, err
	}
	success := false
	defer func() {
		if !success {
			conn.Close()
		}
	}()
	for _, limit := range []struct{ id, value int }{
		{sqlite3.SQLITE_LIMIT_ATTACHED, 0}, {sqlite3.SQLITE_LIMIT_LENGTH, 1 << 20},
		{sqlite3.SQLITE_LIMIT_SQL_LENGTH, appStatementBytes}, {sqlite3.SQLITE_LIMIT_COLUMN, 128},
		{sqlite3.SQLITE_LIMIT_VARIABLE_NUMBER, 1024}, {sqlite3.SQLITE_LIMIT_EXPR_DEPTH, 64},
		{sqlite3.SQLITE_LIMIT_WORKER_THREADS, 0},
	} {
		if _, err = sqlite.Limit(conn, limit.id, limit.value); err != nil {
			return nil, err
		}
	}
	var attached int
	if attached, err = sqlite.Limit(conn, sqlite3.SQLITE_LIMIT_ATTACHED, -1); err != nil || attached != 0 {
		return nil, errors.New("app connection attachment limit unavailable")
	}
	if _, err = conn.ExecContext(ctx, "PRAGMA foreign_keys=ON"); err != nil {
		return nil, err
	}
	var pageSize, actual int64
	if err = conn.QueryRowContext(ctx, "PRAGMA page_size").Scan(&pageSize); err != nil {
		return nil, err
	}
	if pageSize <= 0 {
		return nil, errors.New("invalid app database page size")
	}
	maximum := int64(appDatabaseBytes) / pageSize
	if err = conn.QueryRowContext(ctx, fmt.Sprintf("PRAGMA max_page_count=%d", maximum)).Scan(&actual); err != nil {
		return nil, err
	}
	if actual > maximum {
		return nil, errors.New("app database exceeds its size limit")
	}
	success = true
	return conn, nil
}

// ValidateAppSQL is deliberately conservative, not an authorizer or a hostile-code
// sandbox. Parameters carry user content; unsupported SQL fails before prepare.
func ValidateAppSQL(source string) error {
	if len(source) == 0 || len(source) > appStatementBytes {
		return errors.New("app SQL is empty or too large")
	}
	var tokens []string
	ended := false
	for i := 0; i < len(source); {
		c := source[i]
		if unicode.IsSpace(rune(c)) {
			i++
			continue
		}
		if i+1 < len(source) && source[i:i+2] == "--" {
			for i < len(source) && source[i] != '\n' {
				i++
			}
			continue
		}
		if i+1 < len(source) && source[i:i+2] == "/*" {
			end := strings.Index(source[i+2:], "*/")
			if end < 0 {
				return errors.New("unterminated SQL comment")
			}
			i += end + 4
			continue
		}
		if ended {
			return errors.New("one SQL statement is allowed per batch entry")
		}
		if c == ';' {
			ended = true
			i++
			continue
		}
		if c == '\'' || c == '"' || c == '`' || c == '[' {
			end := c
			if c == '[' {
				end = ']'
			}
			i++
			var word strings.Builder
			closed := false
			for i < len(source) {
				if source[i] == end {
					if i+1 < len(source) && source[i+1] == end {
						word.WriteByte(end)
						i += 2
						continue
					}
					i++
					closed = true
					break
				}
				word.WriteByte(source[i])
				i++
			}
			if !closed {
				return errors.New("unterminated SQL quote")
			}
			token := strings.ToUpper(word.String())
			// SQLite permits single-quoted identifiers in some positions. Reserve
			// our metadata name even there, but do not inspect ordinary literals.
			if strings.HasPrefix(token, "_COVE_") {
				return errors.New("SQL names beginning with _cove_ are reserved for Cove")
			}
			if c != '\'' || strings.HasPrefix(token, "PRAGMA_") || token == "LOAD_EXTENSION" || token == "READFILE" || token == "WRITEFILE" {
				tokens = append(tokens, token)
			}
			continue
		}
		if c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c == '_' {
			start := i
			for i < len(source) && (source[i] >= 'a' && source[i] <= 'z' || source[i] >= 'A' && source[i] <= 'Z' || source[i] >= '0' && source[i] <= '9' || source[i] == '_') {
				i++
			}
			tokens = append(tokens, strings.ToUpper(source[start:i]))
			continue
		}
		i++
	}
	if len(tokens) == 0 {
		return errors.New("SQL statement required")
	}
	switch tokens[0] {
	case "SELECT", "WITH", "INSERT", "UPDATE", "DELETE", "REPLACE", "CREATE", "ALTER", "DROP":
	default:
		return errors.New("unsupported app SQL statement")
	}
	for _, token := range tokens {
		if strings.HasPrefix(token, "_COVE_") {
			return errors.New("SQL names beginning with _cove_ are reserved for Cove")
		}
		switch token {
		case "PRAGMA", "VACUUM", "ATTACH", "DETACH", "LOAD_EXTENSION", "READFILE", "WRITEFILE", "VIRTUAL", "TRIGGER":
			return errors.New("SQL operation is unavailable to apps")
		}
		if strings.HasPrefix(token, "PRAGMA_") {
			return errors.New("pragma functions are unavailable to apps")
		}
	}
	return nil
}

func normalizeAppParams(params []any) ([]any, error) {
	out := make([]any, len(params))
	for i, v := range params {
		switch n := v.(type) {
		case json.Number:
			if value, err := n.Int64(); err == nil {
				out[i] = value
			} else if value, err := n.Float64(); err == nil {
				out[i] = value
			} else {
				return nil, errors.New("invalid SQL number")
			}
		case nil, string, bool, float64, int64, int:
			out[i] = n
		default:
			return nil, errors.New("SQL parameters must be scalar values")
		}
	}
	return out, nil
}

func (app *AppDatabase) SQL(ctx context.Context, generation uint64, statement AppSQLStatement, query bool) (AppSQLResult, error) {
	if err := ValidateAppSQL(statement.SQL); err != nil {
		return AppSQLResult{}, err
	}
	params, err := normalizeAppParams(statement.Params)
	if err != nil {
		return AppSQLResult{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	app.mu.Lock()
	defer app.mu.Unlock()
	if generation != app.generation {
		return AppSQLResult{}, ErrAppGeneration
	}
	conn, err := app.connection(ctx)
	if err != nil {
		return AppSQLResult{}, err
	}
	defer conn.Close()
	if !query {
		result, err := conn.ExecContext(ctx, statement.SQL, params...)
		if err != nil {
			return AppSQLResult{}, err
		}
		changes, err := result.RowsAffected()
		if err != nil {
			return AppSQLResult{}, err
		}
		last, err := result.LastInsertId()
		return AppSQLResult{Changes: changes, LastInsertID: last}, err
	}
	rows, err := conn.QueryContext(ctx, statement.SQL, params...)
	if err != nil {
		return AppSQLResult{}, err
	}
	defer rows.Close()
	columns, err := rows.Columns()
	if err != nil {
		return AppSQLResult{}, err
	}
	result := AppSQLResult{Rows: []map[string]any{}}
	size := 0
	for rows.Next() {
		if len(result.Rows) >= 500 {
			return AppSQLResult{}, errors.New("app query row limit exceeded; add a LIMIT")
		}
		values := make([]any, len(columns))
		targets := make([]any, len(columns))
		for i := range values {
			targets[i] = &values[i]
		}
		if err := rows.Scan(targets...); err != nil {
			return AppSQLResult{}, err
		}
		row := map[string]any{}
		for i, name := range columns {
			row[name] = values[i]
		}
		encoded, err := json.Marshal(row)
		if err != nil {
			return AppSQLResult{}, err
		}
		size += len(encoded)
		if size > appResultBytes {
			return AppSQLResult{}, errors.New("app query result is too large")
		}
		result.Rows = append(result.Rows, row)
	}
	return result, rows.Err()
}

func validateAppBatch(statements []AppSQLStatement) error {
	if len(statements) > 64 {
		return errors.New("app transaction statement limit exceeded")
	}
	total := 0
	for _, statement := range statements {
		if err := ValidateAppSQL(statement.SQL); err != nil {
			return err
		}
		total += len(statement.SQL)
		if total > appResultBytes {
			return errors.New("app transaction is too large")
		}
		if _, err := normalizeAppParams(statement.Params); err != nil {
			return err
		}
	}
	return nil
}

func executeAppBatch(ctx context.Context, conn *sql.Conn, statements []AppSQLStatement) error {
	for _, statement := range statements {
		params, err := normalizeAppParams(statement.Params)
		if err != nil {
			return err
		}
		if _, err := conn.ExecContext(ctx, statement.SQL, params...); err != nil {
			return err
		}
	}
	return nil
}

// Transaction never crosses HTTP requests or waits for application JavaScript.
func (app *AppDatabase) Transaction(ctx context.Context, generation uint64, statements []AppSQLStatement) error {
	if err := validateAppBatch(statements); err != nil {
		return err
	}
	return app.transaction(ctx, generation, func(ctx context.Context, conn *sql.Conn) error { return executeAppBatch(ctx, conn, statements) })
}

func (app *AppDatabase) transaction(ctx context.Context, generation uint64, run func(context.Context, *sql.Conn) error) error {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	app.mu.Lock()
	defer app.mu.Unlock()
	if generation != app.generation {
		return ErrAppGeneration
	}
	conn, err := app.connection(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	if _, err = conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return err
	}
	defer conn.ExecContext(context.Background(), "ROLLBACK")
	if err = run(ctx, conn); err != nil {
		return err
	}
	_, err = conn.ExecContext(ctx, "COMMIT")
	return err
}

// Migration checksums are host-owned metadata, not an App table. Keeping them
// in the same SQLite transaction makes commits, snapshots and restores atomic.
func migrationDigest(step []AppSQLStatement) (string, error) {
	normalized := make([]AppSQLStatement, len(step))
	for i, statement := range step {
		params, err := normalizeAppParams(statement.Params)
		if err != nil {
			return "", err
		}
		normalized[i] = AppSQLStatement{SQL: statement.SQL, Params: params}
	}
	raw, err := json.Marshal(normalized)
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(raw)
	return hex.EncodeToString(digest[:]), nil
}

func (app *AppDatabase) Migrate(ctx context.Context, generation uint64, steps [][]AppSQLStatement) (int, error) {
	return app.migrate(ctx, generation, steps, false)
}

// PrepareInstalledSchema is for local installation only. Existing copies may
// acknowledge identical history. Changed schemas still require desktop startup.
func (app *AppDatabase) PrepareInstalledSchema(ctx context.Context, generation uint64, steps [][]AppSQLStatement) error {
	_, err := app.migrate(ctx, generation, steps, true)
	return err
}

func (app *AppDatabase) migrate(ctx context.Context, generation uint64, steps [][]AppSQLStatement, install bool) (int, error) {
	if len(steps) > 64 {
		return 0, errors.New("too many migration steps")
	}
	digests := make([]string, len(steps))
	for i, step := range steps {
		if err := validateAppBatch(step); err != nil {
			return 0, err
		}
		var err error
		digests[i], err = migrationDigest(step)
		if err != nil {
			return 0, err
		}
	}
	var version int
	err := app.transaction(ctx, generation, func(ctx context.Context, conn *sql.Conn) error {
		if err := conn.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
			return err
		}
		if install {
			if version == 0 {
				var objects int
				if err := conn.QueryRowContext(ctx, "SELECT count(*) FROM sqlite_schema").Scan(&objects); err != nil {
					return err
				}
				if objects != 0 {
					return ErrBrowserAppStartup
				}
			} else if version != len(steps) {
				return ErrBrowserAppStartup
			}
		}
		if version < 0 {
			return errors.New("invalid negative database schema version")
		}
		if version > len(steps) {
			return errors.New("database schema is newer than this app; restore a matching backup")
		}
		if _, err := conn.ExecContext(ctx, "CREATE TABLE IF NOT EXISTS _cove_migrations (version INTEGER PRIMARY KEY, digest TEXT NOT NULL)"); err != nil {
			return err
		}
		var count int
		if err := conn.QueryRowContext(ctx, "SELECT count(*) FROM _cove_migrations").Scan(&count); err != nil {
			return err
		}
		if count != version {
			return errors.New("database migration history is missing or inconsistent; keep an export and create a new copy with this runtime")
		}
		for i := 0; i < version; i++ {
			var digest string
			if err := conn.QueryRowContext(ctx, "SELECT digest FROM _cove_migrations WHERE version=?", i+1).Scan(&digest); err != nil {
				return err
			}
			if digest != digests[i] {
				return fmt.Errorf("migration step %d changed; restore the original step and append a new step", i+1)
			}
		}
		for ; version < len(steps); version++ {
			if err := executeAppBatch(ctx, conn, steps[version]); err != nil {
				return err
			}
			if _, err := conn.ExecContext(ctx, "INSERT INTO _cove_migrations(version,digest) VALUES(?,?)", version+1, digests[version]); err != nil {
				return err
			}
		}
		_, err := conn.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version=%d", version))
		return err
	})
	return version, err
}

// Invalidate advances the preview generation after a validated source reload.
func (app *AppDatabase) Invalidate() {
	app.mu.Lock()
	defer app.mu.Unlock()
	app.discardUploads()
	app.generation++
}

func copyAppDatabase(ctx context.Context, conn *sql.Conn, target string, restore bool) error {
	return conn.Raw(func(raw any) error {
		source, ok := raw.(interface {
			NewBackup(string) (*sqlite.Backup, error)
			NewRestore(string) (*sqlite.Backup, error)
		})
		if !ok {
			return errors.New("SQLite backup is unavailable")
		}
		var backup *sqlite.Backup
		var err error
		if restore {
			backup, err = source.NewRestore(target)
		} else {
			backup, err = source.NewBackup(target)
		}
		if err != nil {
			return err
		}
		for {
			if err = ctx.Err(); err != nil {
				break
			}
			var more bool
			more, err = backup.Step(64)
			if err != nil || !more {
				break
			}
		}
		finish := backup.Finish()
		if err != nil {
			return err
		}
		return finish
	})
}

func (app *AppDatabase) Backup(ctx context.Context) error {
	app.mu.Lock()
	defer app.mu.Unlock()
	conn, err := app.connection(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	temporary := filepath.Join(app.directory, "backup.pending.sqlite")
	_ = os.Remove(temporary)
	if err = copyAppDatabase(ctx, conn, temporary, false); err != nil {
		_ = os.Remove(temporary)
		return err
	}
	return os.Rename(temporary, filepath.Join(app.directory, "backup.sqlite"))
}

func (app *AppDatabase) Restore(ctx context.Context) error {
	app.mu.Lock()
	defer app.mu.Unlock()
	source := filepath.Join(app.directory, "backup.sqlite")
	if _, err := os.Stat(source); err != nil {
		return errors.New("create a backup before restoring")
	}
	conn, err := app.connection(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	before := filepath.Join(app.directory, "before-restore.sqlite")
	_ = os.Remove(before)
	if err = copyAppDatabase(ctx, conn, before, false); err != nil {
		return err
	}
	if err = copyAppDatabase(ctx, conn, source, true); err != nil {
		return err
	}
	app.discardUploads()
	app.generation++
	return nil
}
