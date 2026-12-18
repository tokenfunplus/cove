package persistence

import "context"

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
