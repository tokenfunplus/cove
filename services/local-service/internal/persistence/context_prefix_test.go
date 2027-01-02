package persistence

import (
	"bytes"
	"database/sql"
	"errors"
	"fmt"
	"image"
	"image/png"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

const removeContextPrefixSchema = `
INSERT INTO batch_context_items(generation_batch_id,position,user_message_id,selected_generation_id)
SELECT b.id,c.position,c.user_message_id,c.selected_generation_id
FROM generation_batches b JOIN conversation_context_items c
  ON c.conversation_id=b.conversation_id AND c.position<b.context_length;
DROP INDEX generation_batches_user_message_idx;
DROP INDEX generation_batches_unfrozen_idx;
DROP INDEX generation_batches_unresolved_idx;
DROP INDEX legacy_context_user_idx;
DROP INDEX legacy_context_generation_idx;
DROP TABLE conversation_context_items;
ALTER TABLE generation_batches DROP COLUMN context_length;`

func prefixInput(conversationID, key string) BeginGenerationBatchInput {
	return BeginGenerationBatchInput{
		ConversationID: conversationID, ClientRequestID: key, Body: "Question " + key,
		Targets: []GenerationTargetInput{{ProviderID: "fixture", ModelID: "model", Snapshot: ProviderSnapshot{ProviderID: "fixture", ModelID: "model"}}},
	}
}

func completePrefixBatch(t testing.TB, s *SQLiteStore, input BeginGenerationBatchInput) GenerationBatch {
	t.Helper()
	batch, err := s.BeginGenerationBatch(t.Context(), input)
	if err != nil {
		t.Fatal(err)
	}
	for _, target := range batch.Targets {
		if err := s.CompleteGeneration(t.Context(), CompleteGenerationInput{GenerationID: target.Generation.ID, Body: "Answer " + input.ClientRequestID + " " + target.ModelID}); err != nil {
			t.Fatal(err)
		}
	}
	return batch
}

func checkContextRows(t *testing.T, s *SQLiteStore, shared, legacy int) {
	t.Helper()
	var refs, private, broken int
	err := s.db.QueryRow(`SELECT (SELECT count(*) FROM conversation_context_items),
	(SELECT count(*) FROM batch_context_items),(SELECT count(*) FROM pragma_foreign_key_check)`).Scan(&refs, &private, &broken)
	if err != nil || refs != shared || private != legacy || broken != 0 {
		t.Fatalf("context references: shared=%d private=%d broken=%d, want %d/%d/0: %v", refs, private, broken, shared, legacy, err)
	}
}

func TestConversationContextGrowsByOneReferencePerSelectedTurn(t *testing.T) {
	ctx := t.Context()
	s := projectTestStore(t)
	c, err := s.CreateConversation(ctx, "Shared history")
	if err != nil {
		t.Fatal(err)
	}
	const turns = 96
	var ids []string
	var last GenerationBatch
	for i := range turns {
		preview, err := s.LoadBatchContext(ctx, c.ID)
		if err != nil {
			t.Fatal(err)
		}
		input := prefixInput(c.ID, fmt.Sprint(i))
		last = completePrefixBatch(t, s, input)
		if len(last.ContextItems) != len(ids) || !reflect.DeepEqual(last.ContextItems, preview) {
			t.Fatalf("turn %d differs from preview", i)
		}
		for j, id := range ids {
			if last.ContextItems[j].SelectedGenerationID != id {
				t.Fatalf("turn %d lost selection %d", i, j)
			}
		}
		if i == turns-1 {
			break
		}
		if i%7 == 0 {
			if err := s.SkipGenerationBatchContext(ctx, last.ID); err != nil {
				t.Fatal(err)
			}
		} else {
			ids = append(ids, last.Targets[0].Generation.ID)
		}
	}
	checkContextRows(t, s, len(ids), 0)
	recent, err := s.LoadPredictionTurns(ctx, last.ID, last.Targets[0].Generation.ID)
	if err != nil || len(recent) != 4 {
		t.Fatalf("prediction turns=%d: %v", len(recent), err)
	}
	for i, id := range ids[len(ids)-3:] {
		if recent[i].SelectedGenerationID != id {
			t.Fatalf("prediction lost recent selection %d", i)
		}
	}
	edit := prefixInput(c.ID, "edited")
	edit.EditOfBatchID = last.ID
	branch := completePrefixBatch(t, s, edit)
	replayed, err := s.BeginGenerationBatch(ctx, edit)
	if err != nil || replayed.ID != branch.ID {
		t.Fatal("replay", err)
	}
	checkContextRows(t, s, 2*len(ids), 0)
	if err := s.DeleteConversation(ctx, c.ID); err != nil {
		t.Fatal(err)
	}
	checkContextRows(t, s, len(ids), 0)
	view, err := s.LoadConversation(ctx, branch.ConversationID)
	if err != nil || len(view.GenerationBatches) != len(ids)+1 {
		t.Fatal("branch", err)
	}
	for i, b := range view.GenerationBatches {
		context, err := s.LoadGenerationBatchContext(ctx, b.ID)
		if err != nil || len(context) != i {
			t.Fatalf("inherited turn %d has %d context items: %v", i, len(context), err)
		}
		for j, item := range context {
			original := last.ContextItems[j]
			if item.SelectedGenerationID == original.SelectedGenerationID || item.AssistantBody != original.AssistantBody || item.UserBody != original.UserBody {
				t.Fatalf("branch turn %d lost independent selection %d", i, j)
			}
		}
	}
	if err := s.ClearChatData(ctx); err != nil {
		t.Fatal(err)
	}
	checkContextRows(t, s, 0, 0)
}

func TestContextPrefixUpgradeKeepsExactSnapshotsAndImageOwnership(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	path := filepath.Join(dir, "cove.sqlite")
	s, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	c, err := s.CreateConversation(ctx, "Upgrade")
	if err != nil {
		t.Fatal(err)
	}
	var data bytes.Buffer
	if err := png.Encode(&data, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	picture, err := documents.ParsePNG(ctx, documents.Input{Name: "image.png", Data: data.Bytes()})
	if err != nil {
		t.Fatal(err)
	}
	in := prefixInput(c.ID, "comparison")
	in.AllowImages = true
	in.Attachments = []documents.Prepared{picture}
	in.Targets = append(in.Targets, GenerationTargetInput{ProviderID: "fixture", ModelID: "alternative", Snapshot: ProviderSnapshot{ProviderID: "fixture", ModelID: "alternative"}})
	first := completePrefixBatch(t, s, in)
	selected, alternative := first.Targets[0].Generation, first.Targets[1].Generation
	if err := s.SelectGenerationAnswer(ctx, selected.ID); err != nil {
		t.Fatal(err)
	}
	// Admission fails after context freezing. The rollback must leave selection mutable.
	in = prefixInput(c.ID, "second")
	if _, err := s.BeginGenerationBatch(ctx, in); !errors.Is(err, documents.ErrInvalidDocument) {
		t.Fatal("expected unsupported image", err)
	}
	checkContextRows(t, s, 0, 0)
	if err := s.SelectGenerationAnswer(ctx, selected.ID); err != nil {
		t.Fatal(err)
	}
	in.AllowImages = true
	second := completePrefixBatch(t, s, in)
	in.ClientRequestID = "third"
	third := completePrefixBatch(t, s, in)
	if _, err := s.db.Exec(removeContextPrefixSchema + "PRAGMA user_version=41"); err != nil {
		t.Fatal(err)
	}
	// A pre-freeze database may have captured an earlier selection than the
	// one visible today. Only this snapshot must retain its historical row.
	if _, err := s.db.Exec("UPDATE batch_context_items SET selected_generation_id=? WHERE generation_batch_id=?", alternative.ID, second.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	backups := BackupStore{Directory: dir}
	if err := backups.Prepare("test", nil); err != nil {
		t.Fatal(err)
	}
	list, err := backups.List()
	if err != nil || len(list) != 1 {
		t.Fatal("missing pre-upgrade backup", err)
	}
	for pass := range 2 {
		if pass == 1 {
			if _, err := backups.Restore(list[0].ID); err != nil {
				t.Fatal(err)
			}
		}
		s, err = OpenSQLite(path)
		if err != nil {
			t.Fatal(err)
		}
		defer s.Close()
		if got := pragmaInt(t, s.db, "user_version"); got != schemaVersion {
			t.Fatalf("schema=%d", got)
		}
		checkContextRows(t, s, 2, 1)
		items, err := s.LoadGenerationBatchContext(ctx, second.ID)
		if err != nil || len(items) != 1 || items[0].SelectedGenerationID != alternative.ID {
			t.Fatal("legacy selection changed", err)
		}
		items, err = s.LoadGenerationBatchContext(ctx, third.ID)
		if err != nil || !reflect.DeepEqual(items, third.ContextItems) {
			t.Fatal("shared snapshot changed", err)
		}
		for _, id := range []string{second.ID, third.ID} {
			images, err := s.LoadGenerationBatchImages(ctx, id, true)
			if err != nil || !reflect.DeepEqual(images, second.InputImages) || len(images) != 1 {
				t.Fatal("saved image changed", err)
			}
		}
		retry, err := s.BeginGenerationAttempt(ctx, BeginGenerationAttemptInput{TargetID: first.Targets[0].ID, ClientRequestID: "retry", Snapshot: selected.Snapshot})
		if err != nil {
			t.Fatal(err)
		}
		if err := s.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: retry.ID, Body: "Replacement"}); err != nil {
			t.Fatal(err)
		}
		in.ClientRequestID = "follow-up"
		next := completePrefixBatch(t, s, in)
		if len(next.ContextItems) != 3 || next.ContextItems[0].SelectedGenerationID != selected.ID {
			t.Fatal("retry changed a frozen selection")
		}
		edit := prefixInput(c.ID, "edit")
		edit.EditOfBatchID = second.ID
		edit.AllowImages = true
		copy := completePrefixBatch(t, s, edit)
		if err := s.DeleteConversation(ctx, c.ID); err != nil {
			t.Fatal(err)
		}
		items, err = s.LoadGenerationBatchContext(ctx, copy.ID)
		if err != nil || len(items) != 1 || items[0].AssistantBody != "Answer comparison alternative" {
			t.Fatal("branch lost historical selection", err)
		}
		images, err := s.LoadGenerationBatchImages(ctx, copy.ID, true)
		if err != nil || len(images) != 1 || len(images[items[0].UserMessageID]) != 1 {
			t.Fatal("branch lost image", err)
		}
		checkContextRows(t, s, 1, 0)
		if err := s.Close(); err != nil {
			t.Fatal(err)
		}
	}
}

func TestContextPrefixMigrationRollsBack(t *testing.T) {
	ctx := t.Context()
	s := projectTestStore(t)
	c, err := s.CreateConversation(ctx, "Rollback")
	if err != nil {
		t.Fatal(err)
	}
	first := completePrefixBatch(t, s, prefixInput(c.ID, "first"))
	second := completePrefixBatch(t, s, prefixInput(c.ID, "second"))
	if _, err := s.db.Exec(removeContextPrefixSchema + "PRAGMA user_version=41; CREATE TABLE legacy_context_generation_idx(id INTEGER);"); err != nil {
		t.Fatal(err)
	}
	if err := s.migrate(); err == nil {
		t.Fatal("expected migration failure")
	}
	if pragmaInt(t, s.db, "user_version") != 41 {
		t.Fatal("migration changed schema version")
	}
	var selected string
	if err := s.db.QueryRow("SELECT selected_generation_id FROM batch_context_items WHERE generation_batch_id=?", second.ID).Scan(&selected); err != nil || selected != first.Targets[0].Generation.ID {
		t.Fatal("lost original context", err)
	}
	if err := s.db.QueryRow("SELECT name FROM sqlite_master WHERE name='conversation_context_items'").Scan(&selected); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("partial migration remained", err)
	}
}

func BenchmarkBuildConversationContext(b *testing.B) {
	for _, turns := range []int{100, 1000} {
		b.Run(fmt.Sprint(turns), func(b *testing.B) {
			s, err := OpenSQLite(filepath.Join(b.TempDir(), "context.sqlite"))
			if err != nil {
				b.Fatal(err)
			}
			defer s.Close()
			for b.Loop() {
				c, err := s.CreateConversation(b.Context(), "History")
				if err != nil {
					b.Fatal(err)
				}
				for i := range turns {
					completePrefixBatch(b, s, prefixInput(c.ID, fmt.Sprintf("%s-%d", c.ID, i)))
				}
				b.StopTimer()
				var count int
				if err := s.db.QueryRow("SELECT COUNT(*) FROM conversation_context_items WHERE conversation_id=?", c.ID).Scan(&count); err != nil || count != turns-1 {
					b.Fatal("unexpected growth", count, err)
				}
				if err := s.DeleteConversation(b.Context(), c.ID); err != nil {
					b.Fatal(err)
				}
				b.StartTimer()
			}
		})
	}
}
