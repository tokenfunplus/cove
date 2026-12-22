package persistence

import (
	"context"
	"database/sql"
	"fmt"
)

// Keep the large attachment and project payloads out of the per-target join.
// This reads each batch once, even for a four-way comparison.
func listConversationGenerationBatches(ctx context.Context, db batchReader, conversationID string, window *historyWindow, compact bool) ([]GenerationBatch, error) {
	projection := selectGenerationBatch
	if compact {
		projection = selectCompactBatch
	}
	query := projection + " WHERE conversation_id = ?"
	args := []any{conversationID}
	if window != nil {
		ids := make([]string, len(window.prompts))
		for i, key := range window.prompts {
			ids[i] = key.id
		}
		// Both batch creation and branch copying stamp a batch and its prompt
		// together. Seek by that indexed range, then break ties by prompt ID.
		query += " AND created_at BETWEEN ? AND ? AND user_message_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, user_message_id"
		args = append(args, window.prompts[0].at, window.prompts[len(ids)-1].at, jsonIDs(ids))
	} else {
		query += " ORDER BY created_at, id"
	}
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list conversation generation batches: %w", err)
	}
	defer rows.Close()
	batches := make([]GenerationBatch, 0)
	projects := make(map[string]*ProjectContext)
	for rows.Next() {
		batch, err := scanGenerationBatch(rows, projects)
		if err != nil {
			return nil, fmt.Errorf("scan conversation generation batch: %w", err)
		}
		batches = append(batches, batch)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate conversation generation batches: %w", err)
	}
	if len(batches) == 0 {
		return batches, nil
	}
	if len(batches) == 1 {
		batches[0], err = populateGenerationBatchTargets(ctx, db, batches[0])
		if err != nil {
			return nil, err
		}
		return batches, nil
	}
	byID := make(map[string]*GenerationBatch, len(batches))
	for i := range batches {
		byID[batches[i].ID] = &batches[i]
	}
	scope, arg := "t.generation_batch_id IN (SELECT id FROM generation_batches WHERE conversation_id = ?)", conversationID
	if window != nil {
		scope, arg = "t.generation_batch_id IN (SELECT value FROM json_each(?))", batchIDsJSON(batches)
	}
	if err := readBatchTargets(ctx, db, byID, scope, arg); err != nil {
		return nil, err
	}

	// A retry can leave an older attempt selected. Only those selections need
	// another read, shared across the entire conversation.
	var missing []string
	for _, batch := range batches {
		if batch.SelectedGenerationID != "" && batch.SelectedAnswer == nil {
			missing = append(missing, batch.SelectedGenerationID)
		}
	}
	if len(missing) > 0 {
		if err := readEarlierSelections(ctx, db, byID, missing); err != nil {
			return nil, err
		}
	}
	return batches, nil
}

func selectedAnswerFor(g Generation) *SelectedAnswer {
	return &SelectedAnswer{
		GenerationID: g.ID, AssistantMessageID: g.AssistantMessageID,
		ProviderName: g.Snapshot.ProviderName, ModelID: g.Snapshot.ModelID,
	}
}

// LEFT JOIN preserves a target with a missing attempt so scanning fails instead
// of silently dropping a model from a comparison.
func readBatchTargets(ctx context.Context, db batchReader, batches map[string]*GenerationBatch, scope, id string) error {
	for _, batch := range batches {
		batch.Targets = make([]GenerationTarget, 0, 1)
	}
	rows, err := db.QueryContext(ctx, `SELECT g.*, t.id, t.generation_batch_id, t.provider_id, t.model_id, t.position
 FROM generation_targets t LEFT JOIN (`+generationQuery+`) g ON g.id = t.latest_generation_id
 WHERE `+scope+` ORDER BY t.generation_batch_id, t.position`, id)
	if err != nil {
		return fmt.Errorf("list generation targets: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var target GenerationTarget
		generation, err := scanGenerationWithTarget(rows, &target)
		if err != nil {
			return fmt.Errorf("load target generation: %w", err)
		}
		batch := batches[target.BatchID]
		if batch == nil || generation.GenerationBatchID != batch.ID || generation.GenerationTargetID != target.ID {
			return fmt.Errorf("inconsistent generation target: %w", sql.ErrNoRows)
		}
		target.Generation = generation
		batch.Targets = append(batch.Targets, target)
		if batch.SelectedGenerationID == generation.ID {
			batch.SelectedAnswer = selectedAnswerFor(generation)
		}
	}
	return rows.Err()
}

func readEarlierSelections(ctx context.Context, db batchReader, batches map[string]*GenerationBatch, generationIDs []string) error {
	rows, err := db.QueryContext(ctx, generationQuery+` WHERE id IN (SELECT value FROM json_each(?))`, jsonIDs(generationIDs))
	if err != nil {
		return fmt.Errorf("load earlier selections: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		g, err := scanGeneration(rows)
		if err != nil {
			return fmt.Errorf("load selected answer: %w", err)
		}
		if batch := batches[g.GenerationBatchID]; batch != nil && batch.SelectedGenerationID == g.ID {
			batch.SelectedAnswer = selectedAnswerFor(g)
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, batch := range batches {
		if batch.SelectedGenerationID != "" && batch.SelectedAnswer == nil {
			return fmt.Errorf("load selected answer: %w", sql.ErrNoRows)
		}
	}
	return nil
}
