package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

func (store *SQLiteStore) LoadAttachmentData(ctx context.Context, batchID, documentID string) (documents.Input, error) {
	var snapshotsJSON, dataJSON string
	if err := store.db.QueryRowContext(ctx, `SELECT attachments, attachment_data FROM generation_batches WHERE id = ?`, batchID).Scan(&snapshotsJSON, &dataJSON); err != nil {
		return documents.Input{}, err
	}
	var snapshots []documents.Snapshot
	var data [][]byte
	if err := json.Unmarshal([]byte(snapshotsJSON), &snapshots); err != nil {
		return documents.Input{}, fmt.Errorf("decode attachment snapshots: %w", err)
	}
	if err := json.Unmarshal([]byte(dataJSON), &data); err != nil {
		return documents.Input{}, fmt.Errorf("decode attachment data: %w", err)
	}
	for index, snapshot := range snapshots {
		if snapshot.ID == documentID && index < len(data) {
			return documents.Input{Name: snapshot.Name, Data: data[index]}, nil
		}
	}
	rows, err := store.db.QueryContext(ctx, `SELECT web_search_run FROM generations WHERE generation_batch_id=?`, batchID)
	if err != nil {
		return documents.Input{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var encoded string
		if err := rows.Scan(&encoded); err != nil {
			return documents.Input{}, err
		}
		var run WebSearchRun
		if err := json.Unmarshal([]byte(encoded), &run); err != nil {
			return documents.Input{}, err
		}
		for _, source := range run.Sources {
			if source.ID == documentID {
				return documents.Input{Name: source.Name, Data: source.Data}, nil
			}
		}
	}
	if err := rows.Err(); err != nil {
		return documents.Input{}, err
	}
	return documents.Input{}, sql.ErrNoRows
}

func (store *SQLiteStore) LoadBatchAttachments(ctx context.Context, batchID string) ([]documents.Prepared, error) {
	var snapshotsJSON, dataJSON string
	if err := store.db.QueryRowContext(ctx, `SELECT attachments, attachment_data FROM generation_batches WHERE id = ?`, batchID).Scan(&snapshotsJSON, &dataJSON); err != nil {
		return nil, err
	}
	var snapshots []documents.Snapshot
	var data [][]byte
	if err := json.Unmarshal([]byte(snapshotsJSON), &snapshots); err != nil {
		return nil, err
	}
	if err := json.Unmarshal([]byte(dataJSON), &data); err != nil {
		return nil, err
	}
	if len(snapshots) != len(data) {
		return nil, fmt.Errorf("saved attachment snapshots are inconsistent")
	}
	result := make([]documents.Prepared, len(snapshots))
	for i, snapshot := range snapshots {
		result[i] = documents.Prepared{Snapshot: snapshot, Data: data[i]}
	}
	return result, nil
}

// LoadGenerationBatchImages reads only the originals in this batch's frozen context.
// No context preview, history read, export or event includes the encoded bytes.
func (store *SQLiteStore) LoadGenerationBatchImages(ctx context.Context, batchID string, allowImages bool) (map[string][]string, error) {
	return loadGenerationBatchImages(ctx, store.db, batchID, allowImages)
}

func loadGenerationBatchImages(ctx context.Context, db batchReader, batchID string, allowImages bool) (map[string][]string, error) {
	rows, err := db.QueryContext(ctx, `
WITH turns(id) AS (
  SELECT g.generation_batch_id FROM batch_context_items i
  JOIN generations g ON g.id=i.selected_generation_id WHERE i.generation_batch_id=?
  UNION ALL SELECT ?
)
SELECT b.id, b.user_message_id, a.key FROM turns
JOIN generation_batches b ON b.id=turns.id
JOIN json_each(b.attachments) a
WHERE json_type(a.value,'$.image')='object'
ORDER BY b.id,a.key LIMIT ?`, batchID, batchID, documents.MaxFiles+1)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	type imageRef struct {
		batchID, userID string
		position        int
	}
	var refs []imageRef
	for rows.Next() {
		if !allowImages {
			return nil, fmt.Errorf("%w: This conversation includes an image. Choose an OpenAI-compatible vision model for every target, or start a new text-only chat.", documents.ErrInvalidDocument)
		}
		if len(refs) == documents.MaxFiles {
			return nil, fmt.Errorf("%w: A request can include at most four images across the current turn and selected history. Start a new chat to send more images.", documents.ErrInvalidDocument)
		}
		var ref imageRef
		if err := rows.Scan(&ref.batchID, &ref.userID, &ref.position); err != nil {
			return nil, err
		}
		refs = append(refs, ref)
	}
	if err := rows.Err(); err != nil || len(refs) == 0 {
		return nil, err
	}
	images := make(map[string][]string)
	for _, ref := range refs {
		var encoded string
		if err := db.QueryRowContext(ctx, `SELECT json_extract(attachment_data, ?) FROM generation_batches WHERE id=?`, fmt.Sprintf("$[%d]", ref.position), ref.batchID).Scan(&encoded); err != nil {
			return nil, err
		}
		if encoded == "" {
			return nil, fmt.Errorf("saved image attachment has no original")
		}
		images[ref.userID] = append(images[ref.userID], encoded)
	}
	return images, nil
}
