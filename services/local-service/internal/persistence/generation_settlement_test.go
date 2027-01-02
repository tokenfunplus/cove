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

func TestGenerationSettlementOmitsExcessAggregateUsage(t *testing.T) {
	for _, mode := range []string{"live", "recovery"} {
		t.Run(mode, func(t *testing.T) {
			s, err := OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			ctx := t.Context()
			g := stageTestCompletion(t, s, mode)
			// Valid per-round counts can exceed the storage limit once added.
			input, output := int64(1_000_000_001), int64(42)
			v := GenerationSettlement{GenerationID: g.ID, State: GenerationCompleted, Body: "Final", Metrics: &GenerationMetrics{
				Source: "service", DurationMS: 50, InputTokens: &input, OutputTokens: &output,
			}}
			if mode == "live" {
				err = v.Save(ctx, s)
			} else {
				if err = s.StageGenerationSettlement(ctx, v); err != nil {
					t.Fatal(err)
				}
				err = s.RecoverInterruptedGenerations(ctx)
			}
			if err != nil {
				t.Fatal(err)
			}
			got, err := s.GetGeneration(ctx, g.ID)
			if err != nil || got.State != GenerationCompleted || got.Metrics == nil ||
				got.Metrics.InputTokens != nil || got.Metrics.OutputTokens == nil ||
				*got.Metrics.OutputTokens != output || got.Metrics.DurationMS != 50 {
				t.Fatal("valid answer or measurements lost", err)
			}
			if v.Metrics.InputTokens != &input {
				t.Fatal("mutated the frozen measurements")
			}
		})
	}
}

func TestGenerationJournalBlockedBeforeCreationDoesNotHoldCommit(t *testing.T) {
	s, err := OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err = os.WriteFile(s.pendingGenerations, []byte("occupied"), 0600); err != nil {
		t.Fatal(err)
	}
	id := "00000000-0000-4000-8000-000000000001"
	if err = s.StageGenerationSettlement(t.Context(), GenerationSettlement{GenerationID: id, State: GenerationCompleted, Body: "Final"}); err == nil {
		t.Fatal("wrote a journal under a regular file")
	}
	if err = s.ClearGenerationSettlement(id); err != nil {
		t.Fatal("nonexistent journal blocked settlement", err)
	}
	if data, err := os.ReadFile(s.pendingGenerations); err != nil || string(data) != "occupied" {
		t.Fatal("modified the unrelated file", err)
	}
}
