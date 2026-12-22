package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"
)

// Reads share the main library. Chat-only entries are owned by their conversation.
const memoryMigration = `
CREATE TABLE conversation_memories (
 id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 body TEXT NOT NULL, revision INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX conversation_memories_owner ON conversation_memories(conversation_id);
CREATE VIEW local_memories AS
 SELECT id,CASE WHEN project_id IS NULL THEN 'global' ELSE 'project' END AS scope,
 project_id,NULL AS conversation_id,body,revision,updated_at
 FROM chat_library WHERE kind='memory' AND paused=0
 UNION ALL
 SELECT id,'conversation',NULL,conversation_id,body,revision,updated_at FROM conversation_memories;
CREATE TABLE IF NOT EXISTS intent_corrections (
  id INTEGER PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  kinds TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS intent_corrections_project ON intent_corrections(project_id);
CREATE UNIQUE INDEX IF NOT EXISTS intent_corrections_text ON intent_corrections(COALESCE(project_id,''),body);
`

var (
	ErrInvalidMemory = errors.New("invalid memory or intent correction")
	ErrMemoryChanged = errors.New("memory changed since it was displayed")
	ErrMemoryLimit   = errors.New("this scope already contains 128 memories")
)

type Memory struct {
	ID       string `json:"id"`
	Scope    string `json:"scope"`
	Text     string `json:"text"`
	Revision int64  `json:"revision"`
}

type IntentCorrection struct {
	Text  string   `json:"text"`
	Kinds []string `json:"kinds"`
}

type MemoryStore interface {
	MemoryProject(context.Context, string) (string, error)
	ListMemories(context.Context, string) ([]Memory, error)
	SaveMemory(context.Context, string, Memory) (Memory, error)
	DeleteMemory(context.Context, string, string, int64) error
	ListIntentCorrections(context.Context, string) ([]IntentCorrection, error)
	SaveIntentCorrection(context.Context, string, IntentCorrection) error
	ClearIntentCorrections(context.Context, string) error
}

func (s *SQLiteStore) MemoryProject(ctx context.Context, conversationID string) (string, error) {
	return memoryProject(ctx, s.db, conversationID)
}

func memoryProject(ctx context.Context, db projectReader, conversationID string) (string, error) {
	if conversationID == "" {
		return "", nil
	}
	var projectID string
	err := db.QueryRowContext(ctx, `SELECT COALESCE(project_id,'') FROM conversations WHERE id=?`, conversationID).Scan(&projectID)
	return projectID, err
}

// Resolve membership in the same transaction as each read or change. A new
// ungrouped draft has no conversation yet and can only access global memories.
func (s *SQLiteStore) withMemoryScope(ctx context.Context, conversationID string, run func(*sql.Tx, string) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	projectID, err := memoryProject(ctx, tx, conversationID)
	if err != nil {
		return err
	}
	if err := run(tx, projectID); err != nil {
		return err
	}
	return tx.Commit()
}

const visibleMemory = `(scope='global' OR project_id=? OR conversation_id=?)`

func (s *SQLiteStore) ListMemories(ctx context.Context, conversationID string) ([]Memory, error) {
	entries := []Memory{}
	err := s.withMemoryScope(ctx, conversationID, func(tx *sql.Tx, projectID string) error {
		rows, err := tx.QueryContext(ctx, `SELECT id,scope,body,revision FROM local_memories WHERE `+visibleMemory+` ORDER BY updated_at DESC,id`, projectID, conversationID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var entry Memory
			if err := rows.Scan(&entry.ID, &entry.Scope, &entry.Text, &entry.Revision); err != nil {
				return err
			}
			entries = append(entries, entry)
		}
		return rows.Err()
	})
	return entries, err
}

func validMemoryText(text string, limit int) bool {
	return text != "" && utf8.ValidString(text) && !strings.ContainsRune(text, 0) && utf8.RuneCountInString(text) <= limit
}

func checkMemoryRevision(ctx context.Context, tx *sql.Tx, projectID, conversationID, id string, revision int64) (string, error) {
	var scope string
	var current int64
	if err := tx.QueryRowContext(ctx, `SELECT scope,revision FROM local_memories WHERE id=? AND `+visibleMemory, id, projectID, conversationID).Scan(&scope, &current); err != nil {
		return "", err
	}
	if current != revision {
		return "", ErrMemoryChanged
	}
	return scope, nil
}

func memoryTitle(text string) string {
	title := []rune(strings.Join(strings.Fields(text), " "))
	return string(title[:min(len(title), 48)])
}

func (s *SQLiteStore) SaveMemory(ctx context.Context, conversationID string, entry Memory) (Memory, error) {
	entry.Text = strings.TrimSpace(entry.Text)
	if !validMemoryText(entry.Text, 2000) || editorLength(entry.Text) > 2000 || entry.Revision < 0 || (entry.ID == "") != (entry.Revision == 0) {
		return Memory{}, ErrInvalidMemory
	}
	err := s.withMemoryScope(ctx, conversationID, func(tx *sql.Tx, projectID string) error {
		now := time.Now().UnixMilli()
		if entry.ID != "" {
			scope, err := checkMemoryRevision(ctx, tx, projectID, conversationID, entry.ID, entry.Revision)
			if err != nil {
				return err
			}
			// Editing the text must never expand an entry's visibility.
			if scope != entry.Scope {
				return ErrInvalidMemory
			}
			entry.Revision++
			if scope == "conversation" {
				_, err = tx.ExecContext(ctx, `UPDATE conversation_memories SET body=?,revision=?,updated_at=? WHERE id=?`, entry.Text, entry.Revision, now, entry.ID)
				return err
			}
			var oldBody string
			if err := tx.QueryRowContext(ctx, "SELECT body FROM chat_library WHERE id = ? AND kind = 'memory'", entry.ID).Scan(&oldBody); err != nil {
				return err
			}
			_, err = tx.ExecContext(ctx, `UPDATE chat_library SET title=CASE WHEN title=? THEN ? ELSE title END,
			body=?,revision=?,updated_at=? WHERE id=? AND kind='memory'`, memoryTitle(oldBody), memoryTitle(entry.Text), entry.Text, entry.Revision, now, entry.ID)
			return err
		}

		var project, conversation any
		switch {
		case entry.Scope == "global":
		case entry.Scope == "project" && projectID != "":
			project = projectID
		case entry.Scope == "conversation" && conversationID != "":
			conversation = conversationID
		default:
			return ErrInvalidMemory
		}
		var count int
		if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM local_memories WHERE scope=? AND project_id IS ? AND conversation_id IS ?`, entry.Scope, project, conversation).Scan(&count); err != nil {
			return err
		}
		if count >= 128 {
			return ErrMemoryLimit
		}
		id, err := newID()
		if err != nil {
			return err
		}
		entry.ID, entry.Revision = id, 1
		if conversation != nil {
			_, err = tx.ExecContext(ctx, `INSERT INTO conversation_memories(id,conversation_id,body,revision,updated_at) VALUES(?,?,?,1,?)`, id, conversation, entry.Text, now)
		} else {
			_, err = tx.ExecContext(ctx, `INSERT INTO chat_library(id,project_id,kind,title,body,paused,revision,updated_at) VALUES(?,?,'memory',?,?,0,1,?)`, id, project, memoryTitle(entry.Text), entry.Text, now)
		}
		return err
	})
	if err != nil {
		return Memory{}, err
	}
	return entry, nil
}

func (s *SQLiteStore) DeleteMemory(ctx context.Context, conversationID, id string, revision int64) error {
	if id == "" || revision < 1 {
		return ErrInvalidMemory
	}
	return s.withMemoryScope(ctx, conversationID, func(tx *sql.Tx, projectID string) error {
		scope, err := checkMemoryRevision(ctx, tx, projectID, conversationID, id, revision)
		if err != nil {
			return err
		}
		statement := `DELETE FROM chat_library WHERE id=? AND kind='memory'`
		if scope == "conversation" {
			statement = `DELETE FROM conversation_memories WHERE id=?`
		}
		_, err = tx.ExecContext(ctx, statement, id)
		return err
	})
}

// Corrections are shared by the current project, or by ungrouped chats only.
// Return them oldest first so the most recent label wins during training.
func (s *SQLiteStore) ListIntentCorrections(ctx context.Context, conversationID string) ([]IntentCorrection, error) {
	entries := []IntentCorrection{}
	err := s.withMemoryScope(ctx, conversationID, func(tx *sql.Tx, projectID string) error {
		rows, err := tx.QueryContext(ctx, `SELECT body,kinds FROM intent_corrections WHERE project_id IS NULLIF(?,'') ORDER BY id`, projectID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var entry IntentCorrection
			var kinds string
			if err := rows.Scan(&entry.Text, &kinds); err != nil {
				return err
			}
			if err := json.Unmarshal([]byte(kinds), &entry.Kinds); err != nil {
				return err
			}
			entries = append(entries, entry)
		}
		return rows.Err()
	})
	return entries, err
}

func (s *SQLiteStore) SaveIntentCorrection(ctx context.Context, conversationID string, entry IntentCorrection) error {
	entry.Text = strings.TrimSpace(entry.Text)
	if !validMemoryText(entry.Text, 512) || entry.Kinds == nil {
		return ErrInvalidMemory
	}
	seen := map[string]bool{}
	for _, kind := range entry.Kinds {
		if seen[kind] || (kind != "skill" && kind != "app" && kind != "memory") {
			return ErrInvalidMemory
		}
		seen[kind] = true
	}
	kinds, err := json.Marshal(entry.Kinds)
	if err != nil {
		return err
	}
	return s.withMemoryScope(ctx, conversationID, func(tx *sql.Tx, projectID string) error {
		// Replacing the same text gives it a new position in the most recent 64.
		if _, err := tx.ExecContext(ctx, `INSERT OR REPLACE INTO intent_corrections(project_id,body,kinds) VALUES(NULLIF(?,''),?,?)`, projectID, entry.Text, string(kinds)); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `DELETE FROM intent_corrections WHERE id IN (
  SELECT id FROM intent_corrections WHERE project_id IS NULLIF(?,'') ORDER BY id DESC LIMIT -1 OFFSET 64
)`, projectID)
		return err
	})
}

func (s *SQLiteStore) ClearIntentCorrections(ctx context.Context, conversationID string) error {
	return s.withMemoryScope(ctx, conversationID, func(tx *sql.Tx, projectID string) error {
		_, err := tx.ExecContext(ctx, `DELETE FROM intent_corrections WHERE project_id IS NULLIF(?,'')`, projectID)
		return err
	})
}
