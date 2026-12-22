package persistence

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"reflect"
	"testing"
)

func BenchmarkLoadConversation(b *testing.B) {
	for _, turns := range []int{1, 50, 200} {
		b.Run(fmt.Sprintf("%d-turns", turns), func(b *testing.B) {
			ctx := context.Background()
			store, err := OpenSQLite(filepath.Join(b.TempDir(), "history.sqlite"))
			if err != nil {
				b.Fatal(err)
			}
			defer store.Close()
			conversation, err := store.CreateConversation(ctx, "History")
			if err != nil {
				b.Fatal(err)
			}
			for i := range turns {
				batch, err := store.BeginGenerationBatch(ctx, BeginGenerationBatchInput{
					ConversationID: conversation.ID, ClientRequestID: fmt.Sprintf("turn-%d", i), Body: "Question",
					Targets: []GenerationTargetInput{{ProviderID: "provider", ModelID: "model", Snapshot: ProviderSnapshot{ProviderID: "provider", ProviderName: "Example", ModelID: "model"}}},
				})
				if err != nil {
					b.Fatal(err)
				}
				if err := store.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: batch.Targets[0].Generation.ID, Body: "Example answer"}); err != nil {
					b.Fatal(err)
				}
			}
			b.ReportAllocs()
			for b.Loop() {
				history, err := store.LoadConversation(ctx, conversation.ID)
				if err != nil {
					b.Fatal(err)
				}
				if len(history.GenerationBatches) != turns || len(history.Messages) != turns*2 {
					b.Fatal("incomplete history")
				}
			}
		})
	}
}

type countingHistoryReader struct {
	batchReader
	reads int
}

func (r *countingHistoryReader) QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error) {
	r.reads++
	return r.batchReader.QueryContext(ctx, query, args...)
}
func (r *countingHistoryReader) QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row {
	r.reads++
	return r.batchReader.QueryRowContext(ctx, query, args...)
}

func TestConversationHistoryReadsBatchesTogether(t *testing.T) {
	ctx := context.Background()
	store := projectTestStore(t)
	project, err := store.SaveProject(ctx, "", ProjectInput{Name: "Fixture", Background: "Saved background"})
	if err != nil {
		t.Fatal(err)
	}
	c, err := store.CreateProjectConversation(ctx, "History", project.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	first := projectTestBatch(t, store, c, "first")
	original := first.Targets[0].Generation
	if err := store.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: original.ID, Body: "Original"}); err != nil {
		t.Fatal(err)
	}
	retry, err := store.BeginGenerationAttempt(ctx, BeginGenerationAttemptInput{TargetID: first.Targets[0].ID, ClientRequestID: "retry", Snapshot: original.Snapshot})
	if err != nil {
		t.Fatal(err)
	}
	if err := store.TerminateGeneration(ctx, TerminateGenerationInput{GenerationID: retry.ID, State: GenerationStopped}); err != nil {
		t.Fatal(err)
	}
	second := projectTestBatch(t, store, c, "second")
	if err := store.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: second.Targets[0].Generation.ID, Body: "Second"}); err != nil {
		t.Fatal(err)
	}
	_, expected, err := store.PreviewProjectContext(ctx, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	third, err := store.BeginGenerationBatch(ctx, BeginGenerationBatchInput{
		ConversationID: c.ID, ClientRequestID: "third", Body: "Compare", ExpectedProject: &expected,
		Targets: []GenerationTargetInput{
			{ProviderID: "p", ModelID: "z", Snapshot: ProviderSnapshot{ProviderID: "p", ModelID: "z"}},
			{ProviderID: "p", ModelID: "a", Snapshot: ProviderSnapshot{ProviderID: "p", ModelID: "a"}},
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	reader := &countingHistoryReader{batchReader: store.db}
	batches, err := listConversationGenerationBatches(ctx, reader, c.ID, nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if reader.reads > 3 || len(batches) != 3 {
		t.Fatalf("got %d reads for %d batches", reader.reads, len(batches))
	}
	if batches[0].SelectedAnswer == nil || batches[0].SelectedAnswer.GenerationID != original.ID || batches[0].Targets[0].Generation.ID != retry.ID {
		t.Fatal("retry replaced the selected answer")
	}
	if batches[0].ProjectContext == nil || batches[0].ProjectContext != batches[1].ProjectContext {
		t.Fatal("identical project snapshots were not shared")
	}
	for i, id := range []string{first.ID, second.ID, third.ID} {
		single, err := store.GetGenerationBatch(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(batches[i], single) {
			t.Fatalf("batch %d differs from individual read", i)
		}
	}
	view, err := store.LoadConversation(ctx, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(view.ActiveGenerationBatch, &batches[2]) || view.ActiveGeneration == nil {
		t.Fatal("active comparison is missing or stale")
	}
	if _, err := store.db.ExecContext(ctx, "DELETE FROM generation_project_contexts WHERE batch_id = ?", first.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := store.LoadConversation(ctx, c.ID); err == nil {
		t.Fatal("missing required project snapshot was ignored")
	}
	recent, err := store.LoadConversationPage(ctx, c.ID, ConversationPage{Turns: 2})
	if err != nil || len(recent.GenerationBatches) != 2 || recent.GenerationBatches[0].ProjectContext != recent.GenerationBatches[1].ProjectContext || recent.GenerationBatches[0].ProjectContext == nil {
		t.Fatalf("paged read decoded an unrelated snapshot or lost project deduplication: %v", err)
	}
	if _, err := store.LoadConversationPage(ctx, c.ID, ConversationPage{Turns: 2, Before: third.UserMessageID}); err == nil {
		t.Fatal("paging past the missing required project snapshot did not surface an error")
	}
}
