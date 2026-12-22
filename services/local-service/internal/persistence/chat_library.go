package persistence

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf16"
)

// Explicitly saved copies have their own lifetime. No provider input is assembled here.
const libraryMigration = `
CREATE TABLE chat_library (
 id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('memory','canvas')), title TEXT NOT NULL,
 body TEXT NOT NULL, paused INTEGER NOT NULL, revision INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX chat_library_scope ON chat_library(project_id,updated_at);
CREATE TABLE canvas_versions (
 item_id TEXT NOT NULL REFERENCES chat_library(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, body TEXT NOT NULL, updated_at INTEGER NOT NULL,
 PRIMARY KEY(item_id,revision)
);
PRAGMA user_version=35;`

type LibraryItem struct {
	ID        string `json:"id"`
	ProjectID string `json:"project_id"`
	Kind      string `json:"kind"`
	Title     string `json:"title"`
	Body      string `json:"body"`
	Paused    bool   `json:"paused"`
	Revision  int64  `json:"revision"`
	UpdatedAt int64  `json:"updated_at"`
}

type CanvasVersion struct {
	Revision  int64  `json:"revision"`
	Body      string `json:"body"`
	UpdatedAt int64  `json:"updated_at"`
}

type LibraryStore interface {
	Library(context.Context, string, string) ([]LibraryItem, error)
	CanvasVersions(context.Context, string) ([]CanvasVersion, error)
	SaveLibraryItem(context.Context, LibraryItem) (LibraryItem, error)
	DeleteLibraryItem(context.Context, string, int64) error
}

var ErrLibraryConflict = errors.New("library item or project changed")
var ErrLibraryInput = errors.New("invalid library item")

// Confirm the exact saved items independently of generation context revisions.
// An empty library needs no token, including for older clients.
func projectLibraryToken(ctx context.Context, db projectReader, project string) (string, error) {
	rows, err := db.QueryContext(ctx, `SELECT id,revision FROM chat_library WHERE project_id=?
 UNION ALL SELECT 'skill/'||id,revision FROM personal_skills WHERE project_id=?
 UNION ALL SELECT 'example/'||id,0 FROM intent_corrections WHERE project_id=? ORDER BY 1`, project, project, project)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	digest := sha256.New()
	empty := true
	for rows.Next() {
		var id string
		var revision int64
		if err := rows.Scan(&id, &revision); err != nil {
			return "", err
		}
		empty = false
		fmt.Fprintf(digest, "%s:%d\n", id, revision)
	}
	if err := rows.Err(); err != nil || empty {
		return "", err
	}
	return hex.EncodeToString(digest.Sum(nil)), nil
}

// Textarea maxlength and JavaScript string lengths count UTF-16 code units.
func editorLength(s string) int {
	n := 0
	for _, r := range s {
		n += utf16.RuneLen(r)
	}
	return n
}

func (s *SQLiteStore) Library(ctx context.Context, project, kind string) ([]LibraryItem, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id,COALESCE(project_id,''),kind,title,
 CASE WHEN kind='memory' THEN body ELSE '' END,paused,revision,updated_at
 FROM chat_library WHERE (project_id IS NULL OR project_id=?) AND (?='' OR kind=?) ORDER BY updated_at DESC,id`, project, kind, kind)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []LibraryItem{}
	for rows.Next() {
		var item LibraryItem
		if err = rows.Scan(&item.ID, &item.ProjectID, &item.Kind, &item.Title, &item.Body, &item.Paused, &item.Revision, &item.UpdatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *SQLiteStore) CanvasVersions(ctx context.Context, id string) ([]CanvasVersion, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT revision,body,updated_at FROM chat_library WHERE id=? AND kind='canvas'
 UNION ALL SELECT revision,body,updated_at FROM canvas_versions WHERE item_id=? ORDER BY revision DESC`, id, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	versions := []CanvasVersion{}
	for rows.Next() {
		var v CanvasVersion
		if err = rows.Scan(&v.Revision, &v.Body, &v.UpdatedAt); err != nil {
			return nil, err
		}
		versions = append(versions, v)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if len(versions) == 0 {
		return nil, ErrLibraryConflict
	}
	return versions, nil
}

func (s *SQLiteStore) SaveLibraryItem(ctx context.Context, v LibraryItem) (LibraryItem, error) {
	v.Title = strings.TrimSpace(v.Title)
	if (v.Kind != "memory" && v.Kind != "canvas") || v.Title == "" || strings.ContainsAny(v.Title, "\r\n") || editorLength(v.Title) > 100 ||
		strings.TrimSpace(v.Body) == "" || (v.Kind == "memory" && editorLength(v.Body) > 2000) ||
		(v.Kind == "canvas" && v.Paused) || (v.ID == "") != (v.Revision == 0) || v.Revision < 0 {
		return LibraryItem{}, ErrLibraryInput
	}
	if v.Kind == "canvas" && editorLength(v.Body) > 120000 {
		return LibraryItem{}, ErrLibraryInput
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return LibraryItem{}, err
	}
	defer tx.Rollback()
	v.UpdatedAt = time.Now().UnixMilli()
	var result sql.Result
	if v.ID == "" {
		v.ID, err = newID()
		if err != nil {
			return LibraryItem{}, err
		}
		result, err = tx.ExecContext(ctx, `INSERT INTO chat_library(id,project_id,kind,title,body,paused,revision,updated_at)
 SELECT ?,NULLIF(?,''),?,?,?,?,1,? WHERE ?='' OR EXISTS(SELECT 1 FROM projects WHERE id=?)`, v.ID, v.ProjectID, v.Kind, v.Title, v.Body, v.Paused, v.UpdatedAt, v.ProjectID, v.ProjectID)
	} else {
		if v.Kind == "canvas" {
			_, err = tx.ExecContext(ctx, `INSERT INTO canvas_versions SELECT id,revision,body,updated_at FROM chat_library WHERE id=? AND kind='canvas' AND revision=?`, v.ID, v.Revision)
			if err != nil {
				return LibraryItem{}, err
			}
		}
		result, err = tx.ExecContext(ctx, `UPDATE chat_library SET title=?,body=?,paused=?,revision=revision+1,updated_at=?
 WHERE id=? AND kind=? AND COALESCE(project_id,'')=? AND revision=?`, v.Title, v.Body, v.Paused, v.UpdatedAt, v.ID, v.Kind, v.ProjectID, v.Revision)
	}
	if err != nil {
		return LibraryItem{}, err
	}
	if n, err := result.RowsAffected(); err != nil || n != 1 {
		return LibraryItem{}, ErrLibraryConflict
	}
	v.Revision++
	if v.Kind == "canvas" && v.Revision > 12 {
		if _, err = tx.ExecContext(ctx, "DELETE FROM canvas_versions WHERE item_id=? AND revision<=?", v.ID, v.Revision-12); err != nil {
			return LibraryItem{}, err
		}
	}
	return v, tx.Commit()
}

func (s *SQLiteStore) DeleteLibraryItem(ctx context.Context, id string, revision int64) error {
	result, err := s.db.ExecContext(ctx, "DELETE FROM chat_library WHERE id=? AND revision=?", id, revision)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n != 1 {
		return ErrLibraryConflict
	}
	return nil
}
