package persistence

import (
	"errors"
	"path/filepath"
	"testing"
	"time"
)

func TestArchiveRetentionRechecksSelection(t *testing.T) {
	s, err := OpenSQLite(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx := t.Context()
	var ids []string
	for i := 0; i < 5; i++ {
		c, e := s.CreateConversation(ctx, "Archive")
		if e != nil {
			t.Fatal(e)
		}
		ids = append(ids, c.ID)
		old := time.Now().Add(-100 * 24 * time.Hour).UnixNano()
		if _, e = s.db.Exec("UPDATE conversations SET updated_at=?,archived_at=? WHERE id=?", old, old, c.ID); e != nil {
			t.Fatal(e)
		}
	}
	if err = s.SetConversationPinned(ctx, ids[2], true); err != nil {
		t.Fatal(err)
	}
	if err = s.SetConversationArchived(ctx, ids[3], true); err != nil {
		t.Fatal(err)
	}
	preview, err := s.RetainArchives(ctx, 90, ids[0], ids[1], "")
	if err != nil || len(preview.IDs) != 1 || preview.IDs[0] != ids[4] {
		t.Fatalf("%+v %v", preview, err)
	}
	if _, err = s.RetainArchives(ctx, 90, "", ids[1], preview.Revision); !errors.Is(err, ErrStaleArchivePlan) {
		t.Fatal(err)
	}
	if _, err = s.RetainArchives(ctx, 90, ids[0], ids[1], preview.Revision); err != nil {
		t.Fatal(err)
	}
	items, err := s.ListArchivedConversations(ctx)
	if err != nil || len(items) != 4 {
		t.Fatal(err, len(items))
	}
}
