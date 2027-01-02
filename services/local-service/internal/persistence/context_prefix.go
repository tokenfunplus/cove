package persistence

import (
	"context"
	"database/sql"
	"fmt"
)

// Every Conversation owns an append-only sequence of frozen Selected Answers.
// A Batch captures a prefix length in the same transaction as its user message.
// Before schema 10, a later selection could differ from the one in a saved
// snapshot. Keep the original rows whenever the ordered IDs do not match.
const contextPrefixMigration = `
CREATE INDEX generation_batches_user_message_idx ON generation_batches(user_message_id);
CREATE INDEX generation_batches_unfrozen_idx ON generation_batches(conversation_id, created_at, id) WHERE context_frozen=0;
CREATE INDEX generation_batches_unresolved_idx ON generation_batches(conversation_id) WHERE selected_generation_id IS NULL AND context_skipped=0;
ALTER TABLE generation_batches ADD COLUMN context_length INTEGER CHECK(context_length>=0);
CREATE TABLE conversation_context_items (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK(position>=0),
  user_message_id TEXT NOT NULL REFERENCES messages(id),
  selected_generation_id TEXT NOT NULL REFERENCES generations(id),
  PRIMARY KEY(conversation_id,position)
) WITHOUT ROWID;
CREATE UNIQUE INDEX conversation_context_user_idx ON conversation_context_items(user_message_id);
CREATE INDEX conversation_context_generation_idx ON conversation_context_items(selected_generation_id);

INSERT INTO conversation_context_items(conversation_id,position,user_message_id,selected_generation_id)
SELECT conversation_id, ROW_NUMBER() OVER (PARTITION BY conversation_id ORDER BY created_at,id)-1,
       user_message_id,selected_generation_id
FROM generation_batches
WHERE context_frozen=1 AND selected_generation_id IS NOT NULL AND context_skipped=0;

UPDATE generation_batches AS b SET context_length=(
  SELECT CASE WHEN COUNT(*)=0 OR
    (MIN(i.position)=0 AND MAX(i.position)=COUNT(*)-1 AND COUNT(c.position)=COUNT(*))
    THEN COUNT(*) END
  FROM batch_context_items i
  LEFT JOIN conversation_context_items c ON c.conversation_id=b.conversation_id
    AND c.position=i.position AND c.user_message_id=i.user_message_id
    AND c.selected_generation_id=i.selected_generation_id
  WHERE i.generation_batch_id=b.id
);
DELETE FROM batch_context_items WHERE generation_batch_id IN
  (SELECT id FROM generation_batches WHERE context_length IS NOT NULL);
CREATE INDEX legacy_context_user_idx ON batch_context_items(user_message_id);
CREATE INDEX legacy_context_generation_idx ON batch_context_items(selected_generation_id);
PRAGMA user_version=42;`

// Use the identical immutable range for text, vision and follow-up suggestions.
// NULL lengths identify historical snapshots that need their private rows.
const frozenContext = `
WITH snapshot AS (
  SELECT id,conversation_id,context_length FROM generation_batches WHERE id=?
), frozen_items AS (
  SELECT c.position,c.user_message_id,c.selected_generation_id
  FROM snapshot s JOIN conversation_context_items c ON c.conversation_id=s.conversation_id
  WHERE c.position<s.context_length
  UNION ALL
  SELECT i.position,i.user_message_id,i.selected_generation_id
  FROM snapshot s JOIN batch_context_items i ON i.generation_batch_id=s.id
  WHERE s.context_length IS NULL
)`

// Only newly frozen dispositions may extend the sequence. There is normally
// one, but databases upgraded from before selection freezing can have several.
func freezeContextTx(ctx context.Context, tx *sql.Tx, conversationID string) (int64, error) {
	var length int64
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(position)+1,0)
FROM conversation_context_items WHERE conversation_id=?`, conversationID).Scan(&length); err != nil {
		return 0, fmt.Errorf("read shared context length: %w", err)
	}
	result, err := tx.ExecContext(ctx, `INSERT INTO conversation_context_items
  (conversation_id,position,user_message_id,selected_generation_id)
SELECT conversation_id,?+ROW_NUMBER() OVER (ORDER BY created_at,id)-1,user_message_id,selected_generation_id
FROM generation_batches
WHERE conversation_id=? AND context_frozen=0 AND selected_generation_id IS NOT NULL AND context_skipped=0`, length, conversationID)
	if err != nil {
		return 0, fmt.Errorf("extend shared context: %w", err)
	}
	added, err := result.RowsAffected()
	if err != nil {
		return 0, fmt.Errorf("count new context references: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE generation_batches SET context_frozen=1
WHERE conversation_id=? AND context_frozen=0`, conversationID); err != nil {
		return 0, fmt.Errorf("freeze earlier generation batch dispositions: %w", err)
	}
	return length + added, nil
}
