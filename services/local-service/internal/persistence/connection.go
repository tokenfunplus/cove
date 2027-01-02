package persistence

import (
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite"
)

type SQLiteStore struct {
	db                 *sql.DB
	reader             *sql.DB
	pendingGenerations string
}

func OpenSQLite(path string) (*SQLiteStore, error) {
	if path != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			return nil, fmt.Errorf("create database directory: %w", err)
		}
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, fmt.Errorf("open SQLite database: %w", err)
	}
	// SQLite connection PRAGMAs are connection-scoped; one connection keeps
	// the configured foreign-key, busy-timeout, and WAL behavior consistent.
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	store := &SQLiteStore{db: db}
	if err := store.configure(); err != nil {
		_ = db.Close()
		return nil, err
	}
	if err := store.migrate(); err != nil {
		_ = db.Close()
		return nil, err
	}
	// Keep one configured writer. A separate read-only WAL connection lets
	// a bounded history snapshot run while a generation commits. Never reopen
	// an in-memory database or reinterpret an existing URI.
	if path != "" && path != ":memory:" && !strings.HasPrefix(path, "file:") && !strings.Contains(path, "?") {
		absolute, err := filepath.Abs(path)
		if err != nil {
			_ = db.Close()
			return nil, err
		}
		uri := url.URL{Scheme: "file", Path: filepath.ToSlash(absolute), RawQuery: "mode=ro&_pragma=query_only(1)&_pragma=busy_timeout(5000)"}
		reader, err := sql.Open("sqlite", uri.String())
		if err != nil {
			_ = db.Close()
			return nil, err
		}
		reader.SetMaxOpenConns(1)
		reader.SetMaxIdleConns(1)
		if err = reader.Ping(); err != nil {
			_ = reader.Close()
			_ = db.Close()
			return nil, fmt.Errorf("open history reader: %w", err)
		}
		store.reader = reader
		store.pendingGenerations = absolute + ".pending"
	}
	return store, nil
}

func (store *SQLiteStore) Close() error {
	if store.reader != nil {
		return errors.Join(store.reader.Close(), store.db.Close())
	}
	return store.db.Close()
}

func (store *SQLiteStore) configure() error {
	for _, statement := range []string{
		"PRAGMA foreign_keys = ON",
		"PRAGMA busy_timeout = 5000",
		"PRAGMA journal_mode = WAL",
	} {
		if _, err := store.db.Exec(statement); err != nil {
			return fmt.Errorf("configure SQLite (%s): %w", statement, err)
		}
	}
	return nil
}

func readPragmaInt(db *sql.DB, name string) (int, error) {
	var value int
	if err := db.QueryRow("PRAGMA " + name).Scan(&value); err != nil {
		return 0, err
	}
	return value, nil
}
