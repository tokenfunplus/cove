package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"strconv"

	"github.com/tokenfunplus/cove/services/local-service/internal/apprefs"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

// Backfill one batch at a time. Keep the original snapshots and raw bytes
// untouched for generation, full exports, and source downloads.
func migrateAttachmentHeaders(tx *sql.Tx) error {
	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS generation_attachment_headers (
 batch_id TEXT PRIMARY KEY REFERENCES generation_batches(id) ON DELETE CASCADE,
 payload TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS messages_prompt_idx ON messages(conversation_id,created_at,id) WHERE role='user';
 PRAGMA user_version=37`); err != nil {
		return err
	}
	rows, err := tx.Query(`SELECT id,attachments FROM generation_batches WHERE attachments NOT IN ('[]','null')`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var data []byte
		if err := rows.Scan(&id, &data); err != nil {
			return err
		}
		var docs []documents.Snapshot
		if err := json.Unmarshal(data, &docs); err != nil {
			return err
		}
		if err := saveAttachmentHeaders(context.Background(), tx, id, docs); err != nil {
			return err
		}
	}
	return rows.Err()
}

func saveAttachmentHeaders(ctx context.Context, tx *sql.Tx, batchID string, snapshots []documents.Snapshot) error {
	if len(snapshots) == 0 {
		return nil
	}
	headers := make([]documents.Snapshot, 0, len(snapshots))
	for _, doc := range snapshots {
		// App results can contain inline previews. Keep only the identity
		// needed to mount a visible saved view. Never mutate the input.
		if ref := doc.AppContext; ref != nil {
			doc.AppContext = &apprefs.Reference{Format: ref.Format, Instance: ref.Instance, Release: ref.Release, Name: ref.Name, Publisher: ref.Publisher, App: ref.App, Version: ref.Version, CapturedAt: ref.CapturedAt}
		}
		doc.Deferred = true
		doc.SectionRanges = sectionRanges(doc.Sections)
		doc.Sections = []documents.Section{}
		headers = append(headers, doc)
	}
	data, err := json.Marshal(headers)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT OR REPLACE INTO generation_attachment_headers(batch_id,payload) VALUES (?,?)`, batchID, string(data))
	return err
}

// Preserve gaps in retrieval results. Only consecutive canonical line/page
// identifiers may be combined. Unknown identifiers remain exact singletons.
func sectionRanges(sections []documents.Section) [][2]string {
	var ranges [][2]string
	last := -1
	for _, s := range sections {
		id := s.ID
		n := -1
		if len(id) > 1 && (id[0] == 'L' || id[0] == 'P') && id[1] != '0' {
			if v, err := strconv.ParseUint(id[1:], 10, 31); err == nil {
				n = int(v)
			}
		}
		i := len(ranges) - 1
		if last > 0 && n == last+1 && id[0] == ranges[i][0][0] {
			ranges[i][1] = id
		} else {
			ranges = append(ranges, [2]string{id, id})
		}
		last = n
	}
	return ranges
}

// The header array retains stored document order. Select a single element
// from either JSON column without decoding sibling sources into Go objects.
const attachmentLookup = ` FROM generation_attachment_headers h JOIN generation_batches b ON b.id=h.batch_id,
 json_each(h.payload) j WHERE h.batch_id=? AND json_extract(j.value,'$.id')=? LIMIT 1`

func (store *SQLiteStore) LoadAttachmentSnapshot(ctx context.Context, batchID, documentID string) (documents.Snapshot, error) {
	var data []byte
	if err := store.db.QueryRowContext(ctx, `SELECT json_extract(b.attachments,'$['||j.key||']')`+attachmentLookup, batchID, documentID).Scan(&data); err != nil {
		return documents.Snapshot{}, err
	}
	var doc documents.Snapshot
	if err := json.Unmarshal(data, &doc); err != nil {
		return documents.Snapshot{}, err
	}
	if doc.ID != documentID {
		return documents.Snapshot{}, sql.ErrNoRows
	}
	return doc, nil
}
