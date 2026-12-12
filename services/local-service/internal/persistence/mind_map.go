package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/tokenfunplus/cove/services/local-service/internal/mindmap"
)

const mindMapMigration = `
CREATE TABLE IF NOT EXISTS mind_map_sources (
 batch_id TEXT PRIMARY KEY REFERENCES generation_batches(id) ON DELETE CASCADE,
 excerpts TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mind_map_results (
 message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
 snapshot TEXT NOT NULL
);
PRAGMA user_version = 34;`

func saveMapSource(ctx context.Context, tx *sql.Tx, batchID string, input BeginGenerationBatchInput) error {
	if input.MapSource == nil {
		return nil
	}
	if input.MapHistoryGeneration != "" {
		var admitted bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM batch_context_items WHERE generation_batch_id=? AND selected_generation_id=?)`, batchID, input.MapHistoryGeneration).Scan(&admitted); err != nil {
			return err
		}
		if !admitted {
			return ErrContextDispositionRequired
		}
	}
	data, err := json.Marshal(input.MapSource)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO mind_map_sources(batch_id,excerpts) VALUES (?,?)`, batchID, string(data))
	return err
}

type savedMindMap struct {
	Prose       *string      `json:"prose,omitempty"`
	Result      *mindmap.Map `json:"result,omitempty"`
	Fallback    *mindmap.Map `json:"fallback,omitempty"`
	NeedsSource bool         `json:"needs_source,omitempty"`
}

// Freeze the validated result in the transaction that settles its exact answer.
func freezeMindMap(ctx context.Context, tx *sql.Tx, batchID, messageID, body string) error {
	if batchID == "" {
		return nil
	}
	var raw string
	err := tx.QueryRowContext(ctx, `SELECT excerpts FROM mind_map_sources WHERE batch_id=?`, batchID).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var src mindmap.Source
	if err = json.Unmarshal([]byte(raw), &src); err != nil {
		return err
	}
	projection := mindmap.Project(body, src)
	var saved savedMindMap
	saved.Prose = &projection.Prose
	if len(src.Excerpts) == 0 {
		saved.NeedsSource = true
	} else {
		saved.Result = projection.Result
		if saved.Result == nil {
			saved.Fallback = mindmap.Fallback(src)
		}
	}
	if history := projection.History; history != body {
		if _, err = tx.ExecContext(ctx, `UPDATE messages SET context_body=? WHERE id=?`, history, messageID); err != nil {
			return err
		}
	}
	snapshot, err := json.Marshal(saved)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO mind_map_results(message_id,snapshot) VALUES (?,?)`, messageID, string(snapshot))
	return err
}
