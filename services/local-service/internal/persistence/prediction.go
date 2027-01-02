package persistence

import (
	"context"

	"github.com/tokenfunplus/cove/services/local-service/internal/interactive"
)

// LoadPredictionTurns reads only message text for the selected answers in a
// frozen snapshot plus the exact current attempt authorized by Chat. A gateway
// reply can be used for this draft without changing the saved selection.
// Exclude submissions inside the four-turn window: even the visible question
// can be an automatic summary of values. The marker survives branch copies.
func (store *SQLiteStore) LoadPredictionTurns(ctx context.Context, batchID, generationID string) ([]ContextItem, error) {
	rows, err := store.db.QueryContext(ctx, frozenContext+`, recent AS (
    SELECT position, user_message_id, selected_generation_id FROM frozen_items
    ORDER BY position DESC LIMIT 3
), turns AS (
    SELECT 0 AS current_turn, position, user_message_id, selected_generation_id FROM recent
    UNION ALL
    SELECT 1, 0, b.user_message_id, g.id FROM generation_batches b
    JOIN generations g ON g.generation_batch_id = b.id
    WHERE b.id = ? AND g.id = ? AND b.context_skipped = 0 AND b.context_frozen = 0
)
SELECT turns.selected_generation_id, question.body, answer.body FROM turns
JOIN messages question ON question.id = turns.user_message_id
JOIN generations g ON g.id = turns.selected_generation_id
JOIN messages answer ON answer.id = g.assistant_message_id
JOIN generation_batches source ON source.id = g.generation_batch_id
WHERE instr(COALESCE(source.input_content, ''), ?) = 0
ORDER BY turns.current_turn, turns.position`, batchID, batchID, generationID, interactive.ReferenceMarker)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var turns []ContextItem
	for rows.Next() {
		var item ContextItem
		if err := rows.Scan(&item.SelectedGenerationID, &item.UserBody, &item.AssistantBody); err != nil {
			return nil, err
		}
		turns = append(turns, item)
	}
	return turns, rows.Err()
}
