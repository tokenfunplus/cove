package persistence

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
	"unicode/utf8"
)

func TestConversationPageKeyset(t *testing.T) {
	ctx := t.Context()
	s := projectTestStore(t)
	c, err := s.CreateConversation(ctx, "Ties")
	if err != nil {
		t.Fatal(err)
	}
	for i := range 7 {
		// A keyset must continue across tied timestamps and one-hour gaps.
		at := int64(i/4) * int64(time.Hour)
		for j, role := range []string{"user", "assistant"} {
			body := fmt.Sprintf("Saved %d", i)
			if i == 0 && j == 0 {
				body = strings.Repeat("\U0001f30a", 80)
			}
			if _, err := s.db.ExecContext(ctx, `INSERT INTO messages (id,conversation_id,role,body,created_at) VALUES (?,?,?,?,?)`, fmt.Sprintf("m%d%d", i, j), c.ID, role, body, at); err != nil {
				t.Fatal(err)
			}
		}
	}
	full, err := s.LoadConversation(ctx, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	short, err := s.LoadConversationPage(ctx, c.ID, ConversationPage{Turns: 7})
	if err != nil || !reflect.DeepEqual(short, full) {
		t.Fatalf("changed complete response: %v", err)
	}
	latest, err := s.LoadConversationPage(ctx, c.ID, ConversationPage{Turns: 3})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(latest.Messages, full.Messages[8:]) || len(latest.HistoryIndex) != 7 || latest.HistoryBatchCount == nil || *latest.HistoryBatchCount != 0 {
		t.Fatal("incomplete latest page or metadata")
	}
	for i, entry := range latest.HistoryIndex {
		if entry.Gap != (i == 4) || entry.ID != full.Messages[i*2].ID || (i == 0 && utf8.RuneCountInString(entry.Title) != 72) {
			t.Fatalf("invalid prompt index at %d", i)
		}
	}
	if _, err := s.AddMessage(ctx, c.ID, MessageInput{Role: "user", Body: "Appended"}); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		page       ConversationPage
		start, end int
	}{
		{ConversationPage{Turns: 3, Before: "m40"}, 1, 4},
		{ConversationPage{Turns: 3, Before: "m10"}, 0, 1},
		{ConversationPage{Turns: 3, Before: "m00"}, 0, 0},
		{ConversationPage{Turns: 3, Around: "m31"}, 2, 5},
		{ConversationPage{Turns: 4, Around: "m00"}, 0, 4},
		{ConversationPage{Turns: 1, Around: "m51"}, 5, 6},
		{ConversationPage{Turns: 4, Around: "m40"}, 2, 6},
	} {
		got, err := s.LoadConversationPage(ctx, c.ID, tc.page)
		if err != nil {
			t.Fatalf("%+v: %v", tc.page, err)
		}
		if !reflect.DeepEqual(got.Messages, full.Messages[2*tc.start:2*tc.end]) || got.HistoryIndex != nil || got.HistoryBatchCount != nil || got.GenerationBatches == nil {
			t.Fatalf("bad window for %+v", tc.page)
		}
	}
	for _, p := range []ConversationPage{{Turns: 0}, {Turns: 101}, {Turns: 1, Before: "m30", Around: "m20"}, {Turns: 3, Before: "m31"}, {Turns: 2, Around: "missing"}} {
		if _, err := s.LoadConversationPage(ctx, c.ID, p); err == nil {
			t.Fatalf("accepted %+v", p)
		}
	}
	other, err := s.CreateConversation(ctx, "Other")
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range []ConversationPage{{Turns: 1, Before: "m20"}, {Turns: 1, Around: "m31"}} {
		if _, err := s.LoadConversationPage(ctx, other.ID, p); !errors.Is(err, sql.ErrNoRows) {
			t.Fatalf("unscoped cursor: %v", err)
		}
	}
	if _, err := s.db.ExecContext(ctx, `INSERT INTO messages(id,conversation_id,role,body,created_at) VALUES ('orphan',?,'assistant','Unpaired',-1)`, c.ID); err != nil {
		t.Fatal(err)
	}
	orphan, err := s.LoadConversationPage(ctx, c.ID, ConversationPage{Turns: 2})
	if err != nil || len(orphan.Messages) != 16 || orphan.HistoryIndex != nil {
		t.Fatalf("legacy orphan lost: %v", err)
	}
}

func TestConversationPageKeepsAttemptsWithPrompt(t *testing.T) {
	ctx := t.Context()
	store := projectTestStore(t)
	c, err := store.CreateConversation(ctx, "History")
	if err != nil {
		t.Fatal(err)
	}
	first := projectTestBatch(t, store, c, "first")
	original := first.Targets[0].Generation
	complete := func(g Generation, answer string) {
		t.Helper()
		if err := store.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: g.ID, Body: answer}); err != nil {
			t.Fatal(err)
		}
	}
	complete(original, "First")
	second := projectTestBatch(t, store, c, "second")
	complete(second.Targets[0].Generation, "Second")
	batch, err := store.BeginGenerationBatch(ctx, BeginGenerationBatchInput{
		ConversationID: c.ID, ClientRequestID: "multi", Body: "Compare",
		Targets: []GenerationTargetInput{
			{ProviderID: "p", ModelID: "z", Snapshot: ProviderSnapshot{ProviderID: "p", ModelID: "z"}},
			{ProviderID: "p", ModelID: "a", Snapshot: ProviderSnapshot{ProviderID: "p", ModelID: "a"}},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	complete(batch.Targets[1].Generation, "A")
	page := func(p ConversationPage) ConversationView {
		t.Helper()
		view, err := store.LoadConversationPage(ctx, c.ID, p)
		if err != nil {
			t.Fatal(err)
		}
		return view
	}
	latest := page(ConversationPage{Turns: 1})
	if len(latest.Messages) != 2 || latest.Messages[1].Body != "A" || len(latest.GenerationBatches) != 1 || latest.HistoryBatchCount == nil || *latest.HistoryBatchCount != 3 || latest.ActiveGenerationBatch == nil || latest.ActiveGenerationBatch.ID != batch.ID || latest.ActiveGeneration == nil {
		t.Fatal("incomplete active comparison")
	}
	complete(batch.Targets[0].Generation, "Z")
	retry, err := store.BeginGenerationAttempt(ctx, BeginGenerationAttemptInput{TargetID: first.Targets[0].ID, ClientRequestID: "late", Snapshot: original.Snapshot})
	if err != nil {
		t.Fatal(err)
	}
	active := page(ConversationPage{Turns: 1})
	if len(active.GenerationBatches) != 3 || active.HistoryIndex != nil || active.ActiveGenerationBatch == nil || active.ActiveGenerationBatch.ID != first.ID {
		t.Fatal("active retry missing")
	}
	complete(retry, "First retry")
	latest = page(ConversationPage{Turns: 1})
	if len(latest.Messages) != 3 || latest.Messages[1].Body != "A" || latest.Messages[2].Body != "Z" || latest.GenerationBatches[0].Targets[0].ModelID != "z" || latest.GenerationBatches[0].Targets[1].ModelID != "a" {
		t.Fatal("late retry leaked into comparison or reordered targets")
	}
	full, err := store.LoadConversation(ctx, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(full.Messages) != 8 || full.Messages[7].Body != "First retry" {
		t.Fatal("full chronological view changed")
	}
	for _, cursor := range []string{first.UserMessageID, first.Targets[0].ID, full.Messages[1].ID, full.Messages[7].ID} {
		old := page(ConversationPage{Turns: 2, Around: cursor})
		if !reflect.DeepEqual(old.GenerationBatches, full.GenerationBatches[:2]) || len(old.Messages) != 5 || old.Messages[0].ID != first.UserMessageID || old.Messages[2].Body != "First retry" || old.Messages[3].ID != second.UserMessageID || old.GenerationBatches[0].SelectedAnswer == nil || old.GenerationBatches[0].SelectedAnswer.GenerationID != original.ID {
			t.Fatal("retry lost its selected answer, original turn or latest target")
		}
	}
	// A broken snapshot outside this page must not be decoded.
	if _, err := store.db.ExecContext(ctx, `UPDATE generations SET provider_snapshot='invalid' WHERE id=?`, original.ID); err != nil {
		t.Fatal(err)
	}
	if len(page(ConversationPage{Turns: 1}).Messages) != 3 {
		t.Fatal("unrelated invalid snapshot affected last page")
	}
	if _, err := store.LoadConversationPage(ctx, c.ID, ConversationPage{Turns: 2, Before: batch.UserMessageID}); err == nil {
		t.Fatal("broken selection was silently dropped")
	}
}

// Both measurements use the same real generation batches, immutable context
// references, provider snapshots, search index and messages.
func BenchmarkConversationPages(b *testing.B) {
	ctx := context.Background()
	s, err := OpenSQLite(filepath.Join(b.TempDir(), "history.sqlite"))
	if err != nil {
		b.Fatal(err)
	}
	defer s.Close()
	c, err := s.CreateConversation(ctx, "History")
	if err != nil {
		b.Fatal(err)
	}
	const turns = 500
	var middle string
	for i := range turns {
		batch, err := s.BeginGenerationBatch(ctx, BeginGenerationBatchInput{
			ConversationID: c.ID, ClientRequestID: fmt.Sprintf("turn-%d", i), Body: fmt.Sprintf("What should I record at stop %d?", i+1),
			Targets: []GenerationTargetInput{{ProviderID: "provider", ModelID: "model", Snapshot: ProviderSnapshot{ProviderID: "provider", ProviderName: "Example", ModelID: "model"}}},
		})
		if err != nil {
			b.Fatal(err)
		}
		if i == turns/2 {
			middle = batch.UserMessageID
		}
		if err := s.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: batch.Targets[0].Generation.ID, Body: "Record the time, weather and **shoreline** at each stop."}); err != nil {
			b.Fatal(err)
		}
	}
	for _, tc := range []struct {
		name string
		page ConversationPage
		size int
	}{
		{"full", ConversationPage{}, turns},
		{"latest", ConversationPage{Turns: 40}, 40},
		{"segmented", ConversationPage{Turns: 40, Compact: true}, 40},
		{"around", ConversationPage{Turns: 40, Around: middle}, 40},
	} {
		b.Run(tc.name, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				var v ConversationView
				var err error
				if tc.page.Turns == 0 {
					v, err = s.LoadConversation(ctx, c.ID)
				} else {
					v, err = s.LoadConversationPage(ctx, c.ID, tc.page)
				}
				if err != nil || len(v.Messages) != tc.size*2 || len(v.GenerationBatches) != tc.size {
					b.Fatalf("incomplete history: %v", err)
				}
			}
		})
	}
}

func TestHistoryReaderDuringWriteAndReverseSeek(t *testing.T) {
	ctx := t.Context()
	s, e := OpenSQLite(filepath.Join(t.TempDir(), "history #1.db"))
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	c, e := s.CreateConversation(ctx, "Committed")
	if e != nil {
		t.Fatal(e)
	}
	var ids []string
	for i := 0; i < 27; i++ {
		m, e := s.AddMessage(ctx, c.ID, MessageInput{Role: "user", Body: fmt.Sprint(i)})
		if e != nil {
			t.Fatal(e)
		}
		ids = append(ids, m.ID)
	}
	if _, e = s.reader.Exec("UPDATE conversations SET title='bad'"); e == nil {
		t.Fatal("reader can write")
	}
	tx, e := s.db.Begin()
	if e != nil {
		t.Fatal(e)
	}
	defer tx.Rollback()
	if _, e = tx.Exec("UPDATE conversations SET title='pending'"); e != nil {
		t.Fatal(e)
	}
	timeout, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	for _, start := range []int{0, 10, 19, 22, 26, 27, 30} {
		page, e := s.LoadConversationPage(timeout, c.ID, ConversationPage{Compact: true, Turns: 5, Start: &start})
		if e != nil {
			t.Fatal(e)
		}
		if page.Title != "Committed" || page.HistoryTotal != len(ids) || len(page.Messages) != max(0, min(len(ids)-start, 5)) {
			t.Fatalf("wrong snapshot at %d", start)
		}
		for i, m := range page.Messages {
			if m.ID != ids[start+i] || *page.HistoryIndex[i].Position != start+i {
				t.Fatalf("bad jump at %d", start)
			}
		}
	}
}
