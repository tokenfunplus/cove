package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/interactive"
)

const visualMigration = `
CREATE TABLE visual_records (
 id TEXT PRIMARY KEY,
 generation_id TEXT UNIQUE REFERENCES generations(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 document TEXT NOT NULL,
 state TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 updated_at INTEGER NOT NULL,
 CHECK((generation_id IS NULL AND length(document)>0) OR (generation_id=id AND document=''))
);
PRAGMA user_version=36;`

type VisualRecord struct {
	ID        string             `json:"id"`
	Title     string             `json:"title"`
	Revision  int64              `json:"revision"`
	UpdatedAt int64              `json:"updated_at"`
	State     json.RawMessage    `json:"state,omitempty"`
	Visual    interactive.Visual `json:"visual,omitempty"`
}
type VisualInput struct {
	GenerationID string          `json:"generation_id"`
	Title        string          `json:"title"`
	State        json.RawMessage `json:"state"`
	Revision     int64           `json:"revision"`
}
type VisualStore interface {
	ListVisualApps(context.Context) ([]VisualRecord, error)
	VisualRecord(context.Context, string, bool) (VisualRecord, error)
	SaveVisual(context.Context, string, bool, VisualInput) (VisualRecord, error)
	DeleteVisual(context.Context, string, bool, int64) error
}

func (s *SQLiteStore) ListVisualApps(ctx context.Context) ([]VisualRecord, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT id,title,revision,updated_at FROM visual_records WHERE generation_id IS NULL ORDER BY updated_at DESC,id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []VisualRecord{}
	for rows.Next() {
		var v VisualRecord
		if err = rows.Scan(&v.ID, &v.Title, &v.Revision, &v.UpdatedAt); err != nil {
			return nil, err
		}
		result = append(result, v)
	}
	return result, rows.Err()
}
func (s *SQLiteStore) VisualRecord(ctx context.Context, id string, app bool) (VisualRecord, error) {
	v := VisualRecord{ID: id}
	var raw, state string
	err := s.db.QueryRowContext(ctx, "SELECT title,revision,updated_at,document,state FROM visual_records WHERE id=? AND (generation_id IS NULL)=?", id, app).Scan(&v.Title, &v.Revision, &v.UpdatedAt, &raw, &state)
	if errors.Is(err, sql.ErrNoRows) {
		if !app {
			return v, nil
		}
		return v, ErrLibraryConflict
	}
	if err != nil {
		return v, err
	}
	if app {
		var valid bool
		v.Visual, valid, err = interactive.ParseVisual([]byte(raw))
		if err != nil || !valid {
			return v, ErrLibraryInput
		}
	}
	v.State = json.RawMessage(state)
	return v, nil
}

// Recover the original definition, never one supplied with an update.
// A racing update or delete is still checked by the conditional write.
func (s *SQLiteStore) savedVisualSource(ctx context.Context, id string, app bool, revision int64) (interactive.Visual, error) {
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT CASE WHEN v.generation_id IS NULL THEN v.document ELSE m.body END
 FROM visual_records v LEFT JOIN generations g ON g.id=v.generation_id
 LEFT JOIN messages m ON m.id=g.assistant_message_id
 WHERE v.id=? AND (v.generation_id IS NULL)=? AND v.revision=?`, id, app, revision).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrLibraryConflict
	}
	if err != nil {
		return nil, err
	}
	var doc interactive.Visual
	var ok bool
	if app {
		doc, ok, err = interactive.ParseVisual([]byte(raw))
	} else {
		doc, ok, err = interactive.ExtractVisual(raw)
	}
	if err != nil || !ok {
		return nil, ErrLibraryInput
	}
	return doc, nil
}

func (s *SQLiteStore) SaveVisual(ctx context.Context, id string, app bool, in VisualInput) (VisualRecord, error) {
	var v VisualRecord
	if in.Revision < 0 || (app && (id == "") != (in.Revision == 0)) {
		return v, ErrLibraryInput
	}
	v.UpdatedAt = time.Now().UnixMilli()
	var result sql.Result
	var err error
	v.Revision = in.Revision + 1
	if in.Revision == 0 {
		// A forget and re-save must not revive a stale writer's revision.
		v.Revision = time.Now().UnixMicro()
		source := id
		if app {
			source = in.GenerationID
			v.Title = strings.TrimSpace(in.Title)
			if v.Title == "" || editorLength(v.Title) > 100 || strings.ContainsAny(v.Title, "\x00\n\r") {
				return v, ErrLibraryInput
			}
			id, err = newID()
			if err != nil {
				return v, err
			}
		}
		g, body, e := s.cardSource(ctx, source)
		if e != nil || !interactive.AdvertisedVisual(g.ConfigurationSnapshot.SystemPrompt) || g.ConfigurationSnapshot.MiniApp != nil {
			return v, ErrLibraryInput
		}
		raw, doc, e := interactive.VisualSource(body)
		if e != nil || !interactive.ValidVisualState(in.State, doc) {
			return v, ErrLibraryInput
		}
		if app {
			result, err = s.db.ExecContext(ctx, "INSERT INTO visual_records VALUES(?,NULL,?,?,?,?,?)", id, v.Title, raw, string(in.State), v.Revision, v.UpdatedAt)
		} else {
			result, err = s.db.ExecContext(ctx, "INSERT OR IGNORE INTO visual_records VALUES(?,?,'','',?,?,?)", id, id, string(in.State), v.Revision, v.UpdatedAt)
		}
	} else {
		doc, e := s.savedVisualSource(ctx, id, app, in.Revision)
		if e != nil {
			return v, e
		}
		if !interactive.ValidVisualState(in.State, doc) {
			return v, ErrLibraryInput
		}
		result, err = s.db.ExecContext(ctx, "UPDATE visual_records SET state=?,revision=revision+1,updated_at=? WHERE id=? AND (generation_id IS NULL)=? AND revision=?", string(in.State), v.UpdatedAt, id, app, in.Revision)
	}
	if err != nil {
		return v, err
	}
	if n, e := result.RowsAffected(); e != nil || n != 1 {
		return v, ErrLibraryConflict
	}
	v.ID = id
	return v, nil
}
func (s *SQLiteStore) DeleteVisual(ctx context.Context, id string, app bool, revision int64) error {
	result, err := s.db.ExecContext(ctx, "DELETE FROM visual_records WHERE id=? AND (generation_id IS NULL)=? AND revision=?", id, app, revision)
	if err != nil {
		return err
	}
	if n, e := result.RowsAffected(); e != nil || n != 1 {
		return ErrLibraryConflict
	}
	return nil
}
