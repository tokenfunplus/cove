package persistence

import (
	"path/filepath"
	"testing"
)

func TestSidebarPage(t *testing.T) {
	s, e := OpenSQLite(filepath.Join(t.TempDir(), "history.db"))
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	ctx := t.Context()
	var ids []string
	for i := 0; i < 6; i++ {
		row, e := s.CreateConversation(ctx, "Test")
		if e != nil {
			t.Fatal(e)
		}
		ids = append(ids, row.ID)
	}
	if e = s.SetConversationPinned(ctx, ids[0], true); e != nil {
		t.Fatal(e)
	}
	if e = s.SetConversationArchived(ctx, ids[2], true); e != nil {
		t.Fatal(e)
	}
	all, e := s.ListConversations(ctx)
	if e != nil {
		t.Fatal(e)
	}
	for i := 0; i < len(all); i++ {
		rows, e := s.ListSidebarPage(ctx, false, 1, i)
		if e != nil || len(rows) != 1 || rows[0].ID != all[i].ID {
			t.Fatal(i, e)
		}
	}
	rows, e := s.ListSidebarPage(ctx, true, 5, 0)
	if e != nil || len(rows) != 1 || rows[0].ID != ids[2] {
		t.Fatal(e)
	}
	if _, e = s.ListSidebarPage(ctx, false, 102, 0); e == nil {
		t.Fatal("unbounded range")
	}
}
