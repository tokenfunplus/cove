package studio_test

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/searchworker"
	"github.com/tokenfunplus/cove/services/local-service/internal/studio"
)

type studioFixture struct {
	terms   []string
	planErr error
	score   func([]string) ([]searchworker.Match, error)
}

func (f studioFixture) Terms(context.Context, string) ([]string, error) { return f.terms, f.planErr }
func (f studioFixture) Lexical(_ context.Context, _ string, texts []string) ([]searchworker.Match, error) {
	return f.score(texts)
}

func TestStudioSearchRechecksScopeAfterRanking(t *testing.T) {
	ctx := t.Context()
	db, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	s := studio.New(db, nil)
	conversation, err := db.CreateConversation(ctx, "Report")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.AddMessage(ctx, conversation.ID, persistence.MessageInput{Role: "user", Body: "report note"}); err != nil {
		t.Fatal(err)
	}
	save := func(item persistence.LibraryItem) persistence.LibraryItem {
		t.Helper()
		v, err := db.SaveLibraryItem(ctx, item)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	canvas := save(persistence.LibraryItem{Kind: "canvas", Title: "One", Body: "Report old"})
	memory := save(persistence.LibraryItem{Kind: "memory", Title: "Two", Body: "Report pause"})
	gone := save(persistence.LibraryItem{Kind: "memory", Title: "Three", Body: "Report delete"})
	audio, err := db.SaveStudioAudio(ctx, persistence.StudioAudioInput{
		File:     documents.Input{Name: "review.wav", Data: []byte("RIFF....WAVEfmt ")},
		Segments: []persistence.AudioSegment{{End: 1, Text: "Report recording"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	other, err := db.SaveProject(ctx, "", persistence.ProjectInput{Name: "Unrelated"})
	if err != nil {
		t.Fatal(err)
	}
	save(persistence.LibraryItem{Kind: "memory", Title: "Four", Body: "Report hidden", ProjectID: other.ID})
	save(persistence.LibraryItem{Kind: "memory", Title: "Five", Body: "Report hidden", Paused: true})
	if _, err := db.SaveMemory(ctx, conversation.ID, persistence.Memory{Scope: "conversation", Text: "Report hidden"}); err != nil {
		t.Fatal(err)
	}
	s = studio.New(db, studioFixture{score: func(texts []string) ([]searchworker.Match, error) {
		if len(texts) != 6 || strings.Contains(strings.Join(texts, " "), "hidden") {
			t.Fatal("unexpected scope sent to worker")
		}
		if err := db.DeleteStudioAudio(ctx, audio.ID); err != nil {
			t.Fatal(err)
		}
		if err := db.SetConversationArchived(ctx, conversation.ID, true); err != nil {
			t.Fatal(err)
		}
		canvas.Body = "Report new"
		save(canvas)
		memory.Paused = true
		save(memory)
		if err := db.DeleteLibraryItem(ctx, gone.ID, gone.Revision); err != nil {
			t.Fatal(err)
		}
		return nil, nil
	}})
	got, err := s.Search(ctx, persistence.StudioQuery{Query: "report"})
	if err != nil || len(got.Hits) != 0 {
		t.Fatal("stale results after concurrent changes", err)
	}
	s = studio.New(db, nil)
	got, err = s.Search(ctx, persistence.StudioQuery{Query: "report"})
	if err != nil || len(got.Hits) != 1 || got.Hits[0].Revision != 2 || got.Hits[0].Excerpt != "Report new" {
		t.Fatal("saved canvas was stale", err)
	}
}

func TestStudioSearchFallbackAndCancellation(t *testing.T) {
	ctx := t.Context()
	db, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	s := studio.New(db, nil)
	for _, title := range []string{"orange", "orange apple"} {
		if _, err := db.CreateConversation(ctx, title); err != nil {
			t.Fatal(err)
		}
	}
	input := persistence.StudioQuery{Query: "orange apple", Source: "chat"}
	failed := errors.New("worker unavailable")
	for _, worker := range []studioFixture{
		{planErr: failed},
		{terms: []string{"orange", "apple"}, score: func(texts []string) ([]searchworker.Match, error) {
			if len(texts) != 2 {
				t.Fatal("expanded keyword candidate missing")
			}
			return nil, failed
		}},
	} {
		s = studio.New(db, worker)
		got, err := s.Search(ctx, input)
		if err != nil || !got.RankingUnavailable || len(got.Hits) != 1 || got.Hits[0].Title != "orange apple" || got.Hits[0].MatchedBy != "literal" {
			t.Fatal("fallback exposed a partial hit", err)
		}
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	s = studio.New(db, studioFixture{score: func([]string) ([]searchworker.Match, error) { cancel(); return nil, failed }})
	if _, err := s.Search(ctx, input); !errors.Is(err, context.Canceled) {
		t.Fatal("cancellation triggered fallback", err)
	}
}

func TestStudioSearchNavigatesToMatchingTurn(t *testing.T) {
	worker := os.Getenv("COVE_TEST_SEARCH_WORKER")
	if worker == "" {
		t.Skip("set COVE_TEST_SEARCH_WORKER for Rust integration")
	}
	ctx := t.Context()
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := studio.New(store, searchworker.NewStudio(worker))
	c, err := store.CreateConversation(ctx, "COVE-128")
	if err != nil {
		t.Fatal(err)
	}
	add := func(text string) string {
		t.Helper()
		m, e := store.AddMessage(ctx, c.ID, persistence.MessageInput{Role: "user", Body: text})
		if e != nil {
			t.Fatal(e)
		}
		return m.ID
	}
	add("Reference COVE-1280 and blueberry")
	correct := add("Review COVE-128 and discuss blue fruit")
	for _, tc := range []struct{ query, match string }{
		{"COVE-128", "exact"}, {"blue apples", "keyword"}, {"review", "literal"},
	} {
		got, e := s.Search(ctx, persistence.StudioQuery{Query: tc.query})
		if e != nil || got.RankingUnavailable || len(got.Hits) != 1 || got.Hits[0].MessageID != correct || got.Hits[0].MatchedBy != tc.match {
			t.Fatal("incorrect turn or duplicate chat", tc.query, e)
		}
	}
	if _, err := store.SaveLibraryItem(ctx, persistence.LibraryItem{Kind: "canvas", Title: "Details", Body: "COVE-1280 " + strings.Repeat("more ", 180) + " COVE-128."}); err != nil {
		t.Fatal(err)
	}
	got, err := s.Search(ctx, persistence.StudioQuery{Query: "COVE-128", Source: "canvas"})
	if err != nil || len(got.Hits) != 1 || got.Hits[0].MatchedBy != "exact" || !strings.Contains(got.Hits[0].Excerpt, "COVE-128.") {
		t.Fatal("later identifier obscured by near match", err)
	}
	for _, tc := range []struct{ query, near, target, reason string }{
		{"blue apples", "pineapples", "blue", "keyword"},
		{"lib.rs", "lib.rs.bak", "lib.rs", "exact"},
		{"12.50", "12.50.1", "$12.50", "exact"},
	} {
		body := tc.near + " " + strings.Repeat("more ", 180) + " " + tc.target + "."
		if _, err := store.SaveLibraryItem(ctx, persistence.LibraryItem{Kind: "canvas", Title: "Notes", Body: body}); err != nil {
			t.Fatal(err)
		}
		got, err := s.Search(ctx, persistence.StudioQuery{Query: tc.query, Source: "canvas"})
		if err != nil || len(got.Hits) != 1 || got.Hits[0].MatchedBy != tc.reason || !strings.Contains(got.Hits[0].Excerpt, tc.target+".") {
			t.Errorf("earlier substring hid a later %s match for %s: %v", tc.reason, tc.query, err)
		}
	}
	longTitle := strings.Repeat("prefix ", 32) + "CASE-1234" + strings.Repeat(" text", 120) + " CASE-789"
	if _, err := store.CreateConversation(ctx, longTitle); err != nil {
		t.Fatal(err)
	}
	for query, reason := range map[string]string{"CASE-123": "literal", "CASE-789": "exact", "missing CASE-789": "keyword"} {
		got, err := s.Search(ctx, persistence.StudioQuery{Query: query, Source: "chat"})
		if err != nil || got.RankingUnavailable || len(got.Hits) != 1 || got.Hits[0].MatchedBy != reason || got.Hits[0].Title != longTitle {
			t.Errorf("clipping the title changed the %s match for %s: %v", reason, query, err)
		}
	}
}
