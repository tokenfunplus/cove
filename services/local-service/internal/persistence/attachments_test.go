package persistence

import (
	"context"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/apprefs"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

func TestSourceMigrationFromVersion13PreservesExistingMessages(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "migration.sqlite")
	store, err := OpenSQLite(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	conversation, err := store.CreateConversation(ctx, "Keep this")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.AddMessage(ctx, conversation.ID, MessageInput{Role: "user", Body: "Existing history"}); err != nil {
		t.Fatal(err)
	}
	dropWebSearchSchema(t, store)
	if _, err := store.db.Exec(removeMiniAppsSchema + `DROP TABLE debate_turns; DROP TABLE debate_interventions; DROP TABLE debate_sessions; DROP TABLE conversation_branches; ALTER TABLE messages DROP COLUMN reasoning; ALTER TABLE generations DROP COLUMN metrics; ALTER TABLE generation_batches DROP COLUMN input_content; ALTER TABLE generation_batches DROP COLUMN attachments; ALTER TABLE generation_batches DROP COLUMN attachment_data; ALTER TABLE provider_profiles DROP COLUMN credential_ref; PRAGMA user_version = 13;`); err != nil {
		t.Fatal(err)
	}
	dropConversationSearchIndex(t, store)
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := OpenSQLite(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	view, err := reopened.LoadConversation(ctx, conversation.ID)
	if err != nil || len(view.Messages) != 1 || view.Messages[0].Body != "Existing history" {
		t.Fatal("source migration did not preserve history")
	}
	if got := pragmaInt(t, reopened.db, "user_version"); got != schemaVersion {
		t.Fatalf("schema = %d", got)
	}
}

func TestMigrateAttachmentHeaders(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "sources.sqlite")
	s, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	var docs []documents.Prepared
	for _, body := range []string{"First", "Second\nThird"} {
		doc, err := documents.Parse(ctx, documents.Input{Name: "note.txt", Data: []byte(body)})
		if err != nil {
			t.Fatal(err)
		}
		docs = append(docs, doc)
	}
	payload := "App result"
	docs[1].Snapshot.AppContext = &apprefs.Reference{Name: "Test", Result: apprefs.Result{Text: &payload}}
	c, err := s.CreateConversation(ctx, "Migration")
	if err != nil {
		t.Fatal(err)
	}
	b, err := s.BeginGenerationBatch(ctx, BeginGenerationBatchInput{
		ConversationID: c.ID, ClientRequestID: "first", Body: "Review", InputContent: documents.Prompt("Review", docs), Attachments: docs,
		Targets: []GenerationTargetInput{{ProviderID: "fixture", ModelID: "one", Snapshot: ProviderSnapshot{ProviderID: "fixture", ModelID: "one"}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: b.Targets[0].Generation.ID, Body: "Answer"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(removeMemorySchema + `DROP TABLE generation_attachment_headers; DROP INDEX messages_prompt_idx; PRAGMA user_version=36`); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	next, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer next.Close()
	v, err := next.LoadConversationPage(ctx, c.ID, ConversationPage{Turns: 40, Compact: true})
	if err != nil || len(v.GenerationBatches) != 1 || len(v.GenerationBatches[0].Attachments) != 2 || v.GenerationBatches[0].InputContent != "" {
		t.Fatalf("backfill failed: %v", err)
	}
	app := v.GenerationBatches[0].Attachments[1].AppContext
	if app == nil || app.Name != "Test" || app.Result.Text != nil || docs[1].Snapshot.AppContext.Result.Text == nil {
		t.Fatal("App result leaked or was mutated")
	}
	for i, doc := range docs {
		header := v.GenerationBatches[0].Attachments[i]
		if !header.Deferred || len(header.Sections) != 0 || header.ID != doc.ID {
			t.Fatal("bad header")
		}
		saved, err := next.LoadAttachmentSnapshot(ctx, b.ID, doc.ID)
		if err != nil || !reflect.DeepEqual(saved, doc.Snapshot) {
			t.Fatalf("wrong snapshot %d: %v", i, err)
		}
		original, err := next.LoadAttachmentData(ctx, b.ID, doc.ID)
		if err != nil || !reflect.DeepEqual(original.Data, doc.Data) {
			t.Fatalf("wrong bytes %d: %v", i, err)
		}
	}
	if err := next.DeleteConversation(ctx, c.ID); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := next.db.QueryRow("SELECT COUNT(*) FROM generation_attachment_headers").Scan(&count); err != nil || count != 0 {
		t.Fatal("headers survived deletion")
	}
}

func TestSectionRangesPreserveGaps(t *testing.T) {
	sections := []documents.Section{{ID: "L1"}, {ID: "L2"}, {ID: "L4"}, {ID: "P5"}, {ID: "P6"}}
	want := [][2]string{{"L1", "L2"}, {"L4", "L4"}, {"P5", "P6"}}
	if !reflect.DeepEqual(sectionRanges(sections), want) {
		t.Fatal("ranges included an unavailable section")
	}
}

// Measure the same SQLite snapshot both ways, including attachment and
// provider-input decoding. No network requests or external fixtures.
func BenchmarkAttachmentPage(b *testing.B) {
	ctx := b.Context()
	s, err := OpenSQLite(filepath.Join(b.TempDir(), "sources.sqlite"))
	if err != nil {
		b.Fatal(err)
	}
	defer s.Close()
	c, err := s.CreateConversation(ctx, "Attachments")
	if err != nil {
		b.Fatal(err)
	}
	var last GenerationBatch
	var id string
	for i := range 40 {
		doc, err := documents.Parse(ctx, documents.Input{Name: fmt.Sprintf("note-%02d.txt", i), Data: []byte(fmt.Sprintf("%02d", i) + strings.Repeat("x", 47998))})
		if err != nil {
			b.Fatal(err)
		}
		docs := []documents.Prepared{doc}
		last, err = s.BeginGenerationBatch(ctx, BeginGenerationBatchInput{
			ConversationID: c.ID, ClientRequestID: fmt.Sprintf("source-%d", i), Body: "Read", Attachments: docs, InputContent: documents.Prompt("Read", docs),
			Targets: []GenerationTargetInput{{ProviderID: "fixture", ModelID: "model", Snapshot: ProviderSnapshot{ProviderID: "fixture", ProviderName: "Example", ModelID: "model"}}},
		})
		if err != nil {
			b.Fatal(err)
		}
		if err := s.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: last.Targets[0].Generation.ID, Body: "Done"}); err != nil {
			b.Fatal(err)
		}
		id = doc.ID
	}
	for _, tc := range []struct {
		name    string
		compact bool
	}{{"inline", false}, {"deferred", true}} {
		b.Run(tc.name, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				v, err := s.LoadConversationPage(ctx, c.ID, ConversationPage{Turns: 40, Compact: tc.compact})
				if err != nil || len(v.GenerationBatches) != 40 || v.GenerationBatches[0].Attachments[0].Deferred != tc.compact {
					b.Fatalf("invalid page: %v", err)
				}
			}
		})
	}
	b.Run("single", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			d, err := s.LoadAttachmentSnapshot(ctx, last.ID, id)
			if err != nil || d.Characters != 48000 {
				b.Fatalf("invalid snapshot: %v", err)
			}
		}
	})
}
