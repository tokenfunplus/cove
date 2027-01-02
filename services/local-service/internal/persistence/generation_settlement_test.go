package persistence

import (
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func stageTestCompletion(t *testing.T, s *SQLiteStore, request string) Generation {
	t.Helper()
	ctx := t.Context()
	c, err := s.CreateConversation(ctx, "Test")
	if err != nil {
		t.Fatal(err)
	}
	g, err := s.BeginGeneration(ctx, BeginGenerationInput{ConversationID: c.ID, ClientRequestID: request, Body: "Question"})
	if err != nil {
		t.Fatal(err)
	}
	if err = s.StageGenerationSettlement(ctx, GenerationSettlement{GenerationID: g.ID, State: GenerationCompleted, Body: "Answer"}); err != nil {
		t.Fatal(err)
	}
	return g
}

func TestGenerationRecoveryRespectsCommittedAndDeletedRows(t *testing.T) {
	s, err := OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx := t.Context()
	completed := stageTestCompletion(t, s, "completed")
	deleted := stageTestCompletion(t, s, "deleted")
	if err = s.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: completed.ID, Body: "Committed"}); err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteConversation(ctx, deleted.ConversationID); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(s.pendingGenerations, ".writing-abandoned"), []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = s.RecoverInterruptedGenerations(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err = s.GetGeneration(ctx, deleted.ID); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("recreated deleted data", err)
	}
	view, err := s.LoadConversation(ctx, completed.ConversationID)
	if err != nil || len(view.Messages) != 2 || view.Messages[1].Body != "Committed" {
		t.Fatal("recovery replaced or duplicated the committed answer", err)
	}
	if entries, err := os.ReadDir(s.pendingGenerations); err != nil || len(entries) != 0 {
		t.Fatal("recovery retained stale content", err)
	}
}

func TestGenerationJournalBackupRestore(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "cove.sqlite")
	s, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	g := stageTestCompletion(t, s, "saved")
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	backups := BackupStore{Directory: dir}
	b, err := backups.Create()
	if err != nil {
		t.Fatal(err)
	}
	if _, err = backups.Restore(b.ID); err != nil {
		t.Fatal(err)
	}
	restored, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer restored.Close()
	view, err := restored.LoadConversation(t.Context(), g.ConversationID)
	if err != nil || len(view.Messages) != 2 || view.Messages[1].Body != "Answer" {
		t.Fatal("backup did not replay the saved answer before installation", err)
	}
}

func TestGenerationRecoveryPreservesInvalidJournal(t *testing.T) {
	s, err := OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx := t.Context()
	g := stageTestCompletion(t, s, "test")
	path := filepath.Join(s.pendingGenerations, g.ID+".json")
	if err = os.WriteFile(path, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = s.RecoverInterruptedGenerations(ctx); err == nil {
		t.Fatal("ignored unreadable entry")
	}
	if _, err = os.Stat(path); err != nil {
		t.Fatal("lost the recovery entry", err)
	}
	if saved, err := s.GetGeneration(ctx, g.ID); err != nil || saved.State != GenerationPending {
		t.Fatal("marked the pending generation interrupted", err)
	}
}
