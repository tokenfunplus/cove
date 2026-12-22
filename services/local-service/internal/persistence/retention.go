package persistence

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"time"
)

type ArchivePlan struct {
	IDs       []string `json:"ids"`
	Revision  string   `json:"revision"`
	Projects  int      `json:"projects"`
	Documents int      `json:"documents"`
}

var ErrStaleArchivePlan = errors.New("review archived conversations again")

// An empty revision only previews. Recompute the selection inside the write
// transaction to catch changes made while the confirmation dialog was open.
func (s *SQLiteStore) RetainArchives(ctx context.Context, days int, keep, phone, revision string) (ArchivePlan, error) {
	var plan ArchivePlan
	if days != 30 && days != 90 && days != 365 {
		return plan, ErrStaleArchivePlan
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return plan, err
	}
	defer tx.Rollback()
	if err = tx.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM projects),(SELECT count(*) FROM local_documents)`).Scan(&plan.Projects, &plan.Documents); err != nil {
		return plan, err
	}
	cutoff := time.Now().Add(-time.Duration(days) * 24 * time.Hour).UnixNano()
	rows, err := tx.QueryContext(ctx, `SELECT id,archived_at,updated_at FROM conversations c
 WHERE archived_at < ? AND updated_at < ? AND pinned_at IS NULL AND project_id IS NULL
 AND kind='chat' AND id NOT IN (?,?) AND NOT EXISTS(SELECT 1 FROM debate_sessions d WHERE d.id=c.id)
 AND NOT EXISTS(SELECT 1 FROM generations g WHERE g.conversation_id=c.id AND state NOT IN ('completed','failed','stopped'))
 ORDER BY archived_at,id LIMIT 200`, cutoff, cutoff, keep, phone)
	if err != nil {
		return plan, err
	}
	defer rows.Close()
	plan.IDs = []string{}
	h := sha256.New()
	enc := json.NewEncoder(h)
	_ = enc.Encode(days)
	for rows.Next() {
		var id string
		var archived, updated int64
		if err = rows.Scan(&id, &archived, &updated); err != nil {
			return ArchivePlan{}, err
		}
		plan.IDs = append(plan.IDs, id)
		_ = enc.Encode([]any{id, archived, updated})
	}
	if err = rows.Err(); err != nil {
		return ArchivePlan{}, err
	}
	plan.Revision = hex.EncodeToString(h.Sum(nil))
	if revision == "" {
		return plan, nil
	}
	if revision != plan.Revision {
		return ArchivePlan{}, ErrStaleArchivePlan
	}
	for _, id := range plan.IDs {
		if _, err = tx.ExecContext(ctx, `DELETE FROM conversations WHERE id=?`, id); err != nil {
			return ArchivePlan{}, err
		}
	}
	return plan, tx.Commit()
}
