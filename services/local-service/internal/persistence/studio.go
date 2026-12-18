package persistence

import (
	"context"
	"database/sql"
	"errors"
)

// Check the queue's source inside the admission transaction, before a redirect
// can fork history. A retry keeps its batch ID but replaces its generation.
func checkSteeringTurn(ctx context.Context, tx *sql.Tx, input BeginGenerationBatchInput) error {
	var id string
	err := tx.QueryRowContext(ctx, `SELECT id FROM generation_batches WHERE conversation_id=? ORDER BY created_at DESC, id DESC LIMIT 1`, input.ConversationID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrContextDispositionChanged
	}
	if err != nil {
		return err
	}
	last, err := getGenerationBatch(ctx, tx, id)
	if err != nil {
		return err
	}
	if len(last.Targets) != 1 || len(input.Targets) != 1 || last.ContextSkipped || last.ContextFrozen {
		return ErrContextDispositionChanged
	}
	prior := last.Targets[0].Generation
	next := input.Targets[0]
	if prior.ID != input.SteeringGenerationID || prior.Verification.Status == VerificationFailed {
		return ErrContextDispositionChanged
	}
	if prior.Snapshot.ProviderID != next.ProviderID || prior.Snapshot.ModelID != next.ModelID ||
		prior.Snapshot.Destination != next.Snapshot.Destination || prior.Snapshot.PrivacyMode != next.Snapshot.PrivacyMode {
		return ErrProviderProfileChanged
	}
	if input.EditOfBatchID != "" {
		if input.EditOfBatchID != id || last.State != GenerationBatchStopped || prior.State != GenerationStopped {
			return ErrContextDispositionChanged
		}
	} else if last.State != GenerationBatchCompleted || prior.State != GenerationCompleted || prior.Verification.Status == VerificationPending ||
		last.SelectedGenerationID != prior.ID || prior.AssistantMessageID == "" {
		return ErrContextDispositionChanged
	}
	return nil
}

type BranchLink struct {
	ID     string `json:"id"`
	Parent string `json:"parent"`
	Batch  string `json:"batch"`
}

func (s *SQLiteStore) BranchLinks(ctx context.Context) ([]BranchLink, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT conversation_id,source_conversation_id,source_batch_id FROM conversation_branches ORDER BY conversation_id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []BranchLink{}
	for rows.Next() {
		var b BranchLink
		if err := rows.Scan(&b.ID, &b.Parent, &b.Batch); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}
