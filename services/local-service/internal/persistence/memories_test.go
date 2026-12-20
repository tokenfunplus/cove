package persistence

import (
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

const removeMemorySchema = `DROP TABLE personal_skills; DROP VIEW local_memories; DROP TABLE conversation_memories; DROP TABLE intent_corrections;`

func TestMemoryMigrationFromSchema33(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "schema33.sqlite")
	s, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.SaveProject(ctx, "", ProjectInput{Name: "Project", Background: "Keep this background."})
	if err != nil {
		t.Fatal(err)
	}
	c, err := s.CreateProjectConversation(ctx, "Existing chat", p.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.AddMessage(ctx, c.ID, MessageInput{Role: "user", Body: "Do not extract this."}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(removeLibrarySchema + `ALTER TABLE conversations DROP COLUMN kind; PRAGMA user_version=33;`); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if pragmaInt(t, s.db, "user_version") != schemaVersion {
		t.Fatal("upgrade did not complete")
	}
	if project, err := s.GetProject(ctx, p.ID); err != nil || project.Background != p.Background {
		t.Fatal("project was modified during upgrade", err)
	}
	if view, err := s.LoadConversation(ctx, c.ID); err != nil || view.ProjectID != p.ID || len(view.Messages) != 1 {
		t.Fatal("history was modified during upgrade", err)
	}
	if entries, err := s.ListMemories(ctx, c.ID); err != nil || entries == nil || len(entries) != 0 {
		t.Fatal("memory collection should start empty", err)
	}
	if entries, err := s.ListIntentCorrections(ctx, c.ID); err != nil || entries == nil || len(entries) != 0 {
		t.Fatal("correction collection should start empty", err)
	}
}

func TestMemoryMigrationRollsBack(t *testing.T) {
	s := projectTestStore(t)
	if _, err := s.db.Exec(`DROP VIEW local_memories; PRAGMA user_version=37;`); err != nil {
		t.Fatal(err)
	}
	if err := s.migrate(); err == nil {
		t.Fatal("unexpected preexisting table should prevent migration")
	}
	if pragmaInt(t, s.db, "user_version") != 37 {
		t.Fatal("failed migration advanced schema version")
	}
	var count int
	if err := s.db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE name='local_memories'`).Scan(&count); err != nil || count != 0 {
		t.Fatal("failed migration left partial state", err)
	}
}

func TestMemoryProjectRejectsUnknownConversation(t *testing.T) {
	s := projectTestStore(t)
	if _, err := s.MemoryProject(t.Context(), "missing"); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("unknown conversation fell back to ungrouped access", err)
	}
	if id, err := s.MemoryProject(t.Context(), ""); err != nil || id != "" {
		t.Fatal("new ungrouped draft cannot access global memories", err)
	}
}

func memoryTestChat(t *testing.T, s *SQLiteStore, projectID string) Conversation {
	t.Helper()
	c, err := s.CreateProjectConversation(t.Context(), "Memory test", projectID, "")
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func saveTestMemory(t *testing.T, s *SQLiteStore, chat, scope string) Memory {
	t.Helper()
	entry, err := s.SaveMemory(t.Context(), chat, Memory{Scope: scope, Text: "  Example fact  "})
	if err != nil || entry.ID == "" || entry.Revision != 1 || entry.Scope != scope || entry.Text != "Example fact" {
		t.Fatal("memory was not saved as expected", err)
	}
	return entry
}

func requireMemories(t *testing.T, s *SQLiteStore, chat string, want ...Memory) {
	t.Helper()
	entries, err := s.ListMemories(t.Context(), chat)
	if err != nil || len(entries) != len(want) {
		t.Fatalf("got %d memories, want %d: %v", len(entries), len(want), err)
	}
	for _, entry := range want {
		if !slices.Contains(entries, entry) {
			t.Fatalf("expected %s memory missing", entry.Scope)
		}
	}
}

func TestMemoriesRespectCurrentMembershipAndOwnerDeletion(t *testing.T) {
	ctx := t.Context()
	s := projectTestStore(t)
	p, err := s.SaveProject(ctx, "", ProjectInput{Name: "One"})
	if err != nil {
		t.Fatal(err)
	}
	q, err := s.SaveProject(ctx, "", ProjectInput{Name: "Two"})
	if err != nil {
		t.Fatal(err)
	}
	a, b, c := memoryTestChat(t, s, p.ID), memoryTestChat(t, s, p.ID), memoryTestChat(t, s, q.ID)
	global := saveTestMemory(t, s, "", "global")
	project := saveTestMemory(t, s, a.ID, "project")
	chat := saveTestMemory(t, s, a.ID, "conversation")
	other := saveTestMemory(t, s, c.ID, "project")
	requireMemories(t, s, "", global)
	requireMemories(t, s, a.ID, global, project, chat)
	requireMemories(t, s, b.ID, global, project)
	requireMemories(t, s, c.ID, global, other)
	if err := s.MoveConversation(ctx, a.ID, q.ID, a.MembershipRevision); err != nil {
		t.Fatal(err)
	}
	if id, err := s.MemoryProject(ctx, a.ID); err != nil || id != q.ID {
		t.Fatal("move did not refresh project", err)
	}
	requireMemories(t, s, a.ID, global, other, chat)
	if _, err := s.SaveMemory(ctx, a.ID, project); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("old project memory remained editable", err)
	}
	if err := s.DeleteMemory(ctx, c.ID, chat.ID, chat.Revision); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("other chat memory could be deleted", err)
	}
	requireMemories(t, s, b.ID, global, project)
	q, err = s.GetProject(ctx, q.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteProject(ctx, q.ID, q.Revision, false, "", q.LibraryToken); err != nil {
		t.Fatal(err)
	}
	requireMemories(t, s, a.ID, global, chat)
	if err := s.DeleteConversation(ctx, a.ID); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM local_memories`).Scan(&count); err != nil || count != 2 {
		t.Fatal("orphaned memories after deleting owners", err)
	}
	requireMemories(t, s, b.ID, global, project)
}

func TestMemoryRevisionAndBounds(t *testing.T) {
	ctx := t.Context()
	s := projectTestStore(t)
	c := memoryTestChat(t, s, "")
	for _, entry := range []Memory{
		{Scope: "global", Text: "\t"}, {Scope: "global", Text: "bad\x00text"},
		{Scope: "global", Text: strings.Repeat("x", 2001)},
		{Scope: "global", Text: strings.Repeat("\U0001F4C4", 1001)},
		{Scope: "global", Text: "x", Revision: 2}, {Scope: "conversation", Text: "x"},
		{Scope: "project", Text: "x"}, {Scope: "other", Text: "x"},
	} {
		if _, err := s.SaveMemory(ctx, "", entry); !errors.Is(err, ErrInvalidMemory) {
			t.Fatal("invalid memory accepted", err)
		}
	}
	if _, err := s.SaveMemory(ctx, c.ID, Memory{Scope: "project", Text: "x"}); !errors.Is(err, ErrInvalidMemory) {
		t.Fatal("ungrouped chat wrote project memory", err)
	}
	if _, err := s.SaveMemory(ctx, "missing", Memory{Scope: "global", Text: "x"}); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("missing chat wrote global memory", err)
	}
	first := saveTestMemory(t, s, c.ID, "conversation")
	edit := first
	edit.Scope = "global"
	if _, err := s.SaveMemory(ctx, c.ID, edit); !errors.Is(err, ErrInvalidMemory) {
		t.Fatal("editing widened scope", err)
	}
	edit.Scope = first.Scope
	edit.Text = strings.Repeat("\u4e00", 2000)
	updated, err := s.SaveMemory(ctx, c.ID, edit)
	if err != nil || updated.Revision != 2 || updated.ID != first.ID || updated.Text != edit.Text {
		t.Fatal("failed to save a Unicode memory at the limit", err)
	}
	if _, err := s.SaveMemory(ctx, c.ID, first); !errors.Is(err, ErrMemoryChanged) {
		t.Fatal("stale edit accepted", err)
	}
	if err := s.DeleteMemory(ctx, c.ID, first.ID, first.Revision); !errors.Is(err, ErrMemoryChanged) {
		t.Fatal("stale deletion accepted", err)
	}
	requireMemories(t, s, c.ID, updated)
	if err := s.DeleteMemory(ctx, c.ID, updated.ID, updated.Revision); err != nil {
		t.Fatal(err)
	}
	requireMemories(t, s, c.ID)
	for range 128 {
		saveTestMemory(t, s, "", "global")
	}
	if _, err := s.SaveMemory(ctx, c.ID, Memory{Scope: "global", Text: "overflow"}); !errors.Is(err, ErrMemoryLimit) {
		t.Fatal("global limit not enforced", err)
	}
	saveTestMemory(t, s, c.ID, "conversation")
}

func TestIntentCorrectionsAreScopedBoundedAndReplaceable(t *testing.T) {
	ctx := t.Context()
	s := projectTestStore(t)
	p, err := s.SaveProject(ctx, "", ProjectInput{Name: "Project"})
	if err != nil {
		t.Fatal(err)
	}
	a, b, c := memoryTestChat(t, s, p.ID), memoryTestChat(t, s, p.ID), memoryTestChat(t, s, "")
	for _, entry := range []IntentCorrection{
		{Text: " ", Kinds: []string{}}, {Text: strings.Repeat("x", 513), Kinds: []string{}},
		{Text: "example"}, {Text: "example", Kinds: []string{"unsupported"}},
		{Text: "example", Kinds: []string{"skill", "skill"}},
	} {
		if err := s.SaveIntentCorrection(ctx, "", entry); !errors.Is(err, ErrInvalidMemory) {
			t.Fatal("invalid correction accepted", err)
		}
	}
	if err := s.SaveIntentCorrection(ctx, "", IntentCorrection{Text: "query 0", Kinds: []string{"app"}}); err != nil {
		t.Fatal(err)
	}
	for i := range 65 {
		if err := s.SaveIntentCorrection(ctx, a.ID, IntentCorrection{Text: fmt.Sprintf("query %d", i), Kinds: []string{"skill", "memory"}}); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.SaveIntentCorrection(ctx, b.ID, IntentCorrection{Text: "  query 1 ", Kinds: []string{}}); err != nil {
		t.Fatal(err)
	}
	entries, err := s.ListIntentCorrections(ctx, a.ID)
	if err != nil || len(entries) != 64 || entries[63].Text != "query 1" || entries[63].Kinds == nil || len(entries[63].Kinds) != 0 ||
		entries[62].Text != "query 64" || !slices.Equal(entries[62].Kinds, []string{"skill", "memory"}) || entries[0].Text != "query 2" {
		t.Fatal("correction replacement or eviction changed the wrong entries", err)
	}
	if entries, err := s.ListIntentCorrections(ctx, c.ID); err != nil || len(entries) != 1 || !slices.Equal(entries[0].Kinds, []string{"app"}) {
		t.Fatal("project corrections affected ungrouped chats", err)
	}
	if err := s.ClearIntentCorrections(ctx, c.ID); err != nil {
		t.Fatal(err)
	}
	if entries, err := s.ListIntentCorrections(ctx, ""); err != nil || len(entries) != 0 {
		t.Fatal("ungrouped corrections still exist", err)
	}
	if entries, err := s.ListIntentCorrections(ctx, b.ID); err != nil || len(entries) != 64 {
		t.Fatal("ungrouped reset affected project", err)
	}
	p, err = s.GetProject(ctx, p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteProject(ctx, p.ID, p.Revision, false, "", p.LibraryToken); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM intent_corrections`).Scan(&count); err != nil || count != 0 {
		t.Fatal("deleted project left correction data", err)
	}
}

func TestClearChatDataPreservesIndependentMemories(t *testing.T) {
	ctx := t.Context()
	s := projectTestStore(t)
	p, err := s.SaveProject(ctx, "", ProjectInput{Name: "Project"})
	if err != nil {
		t.Fatal(err)
	}
	c := memoryTestChat(t, s, p.ID)
	for _, scope := range []string{"global", "project", "conversation"} {
		saveTestMemory(t, s, c.ID, scope)
	}
	for _, chat := range []string{"", c.ID} {
		if err := s.SaveIntentCorrection(ctx, chat, IntentCorrection{Text: "example", Kinds: []string{"app"}}); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.ClearChatData(ctx); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := s.db.QueryRow(`SELECT (SELECT count(*) FROM conversation_memories) + (SELECT count(*) FROM intent_corrections)`).Scan(&count); err != nil || count != 0 {
		t.Fatal("clear history retained private memory or corrections", err)
	}
	if items, err := s.Library(ctx, p.ID, "memory"); err != nil || len(items) != 2 {
		t.Fatal("clearing chats removed shared memories", err)
	}
}
