package chat

import (
	"context"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	intent "github.com/tokenfunplus/cove-intent"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type inlineTestStore struct {
	*persistence.SQLiteStore
	memoryReads, correctionReads int
}

func (s *inlineTestStore) ListMemories(ctx context.Context, id string) ([]persistence.Memory, error) {
	s.memoryReads++
	return s.SQLiteStore.ListMemories(ctx, id)
}

func (s *inlineTestStore) ListIntentCorrections(ctx context.Context, id string) ([]persistence.IntentCorrection, error) {
	s.correctionReads++
	return s.SQLiteStore.ListIntentCorrections(ctx, id)
}

func newInlineTestService(t *testing.T) (*Service, *inlineTestStore) {
	t.Helper()
	db, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "inline.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	store := &inlineTestStore{SQLiteStore: db}
	s := NewService(store, nil, nil)
	s.SetIntentModel(intent.Bundled())
	return s, store
}

func TestSuggestInlineDisabledAndExtractionOnly(t *testing.T) {
	ctx := t.Context()
	s, store := newInlineTestService(t)
	c, err := s.CreateConversation(ctx, "Draft")
	if err != nil {
		t.Fatal(err)
	}
	scope := SuggestionScope{ConversationID: c.ID}
	s.SetSuggestionApps(catalogHook(func() { t.Fatal("inspected apps without an active ranking request") }))
	for _, tc := range []struct {
		draft   string
		enabled bool
	}{
		{"I prefer green tea.", false},
		{" \n ", true},
		{"I prefer tea." + strings.Repeat(" ", 500) + "Do not remember it.", true},
	} {
		got, err := s.SuggestInline(ctx, scope, tc.draft, tc.enabled, tc.enabled)
		if err != nil || len(got.Matches)+len(got.Proposals)+got.MemoryCount != 0 {
			t.Fatal("disabled, blank or overlong draft produced suggestions", err)
		}
	}
	if store.memoryReads != 0 || store.correctionReads != 0 {
		t.Fatal("skipped drafts accessed private data")
	}
	entry, err := s.SaveMemory(ctx, scope, persistence.Memory{Scope: "conversation", Text: "I prefer green tea."})
	if err != nil {
		t.Fatal(err)
	}
	got, err := s.SuggestInline(ctx, scope, "I prefer green tea. I use Go.", false, true)
	if err != nil || got.MemoryCount != 0 || len(got.Matches) != 0 || !slices.Equal(got.Proposals, []string{"I use Go"}) {
		t.Fatal("extraction should only propose new statements", err)
	}
	if store.correctionReads != 0 || s.suggestions.model != nil || len(s.webSources) != 0 {
		t.Fatal("extraction loaded the classifier or prepared a source")
	}
	if entries, err := store.ListMemories(ctx, c.ID); err != nil || !slices.Equal(entries, []persistence.Memory{entry}) {
		t.Fatal("extraction changed saved memory", err)
	}
	if examples, err := store.ListIntentCorrections(ctx, c.ID); err != nil || len(examples) != 0 {
		t.Fatal("extraction saved a training example", err)
	}
	if view, err := store.LoadConversation(ctx, c.ID); err != nil || len(view.Messages)+len(view.GenerationBatches) != 0 {
		t.Fatal("extraction changed history", err)
	}
}

func TestSuggestInlineCachesCorrectionsPerProject(t *testing.T) {
	ctx := t.Context()
	s, store := newInlineTestService(t)
	scope := func(projectID string) SuggestionScope {
		t.Helper()
		c, err := s.CreateProjectConversation(ctx, "", projectID, "")
		if err != nil {
			t.Fatal(err)
		}
		return SuggestionScope{ConversationID: c.ID, ProjectID: projectID}
	}
	project := func(name string) string {
		t.Helper()
		p, err := s.SaveProject(ctx, "", persistence.ProjectInput{Name: name})
		if err != nil {
			t.Fatal(err)
		}
		return p.ID
	}
	a, b := scope(project("A")), scope(project("B"))
	sibling := scope(a.ProjectID)
	const query = "OCR this receipt"
	correct := func(target SuggestionScope, kinds []string) {
		t.Helper()
		if err := s.CorrectIntent(ctx, target, persistence.IntentCorrection{Text: query, Kinds: kinds}); err != nil {
			t.Fatal(err)
		}
	}
	check := func(target SuggestionScope, show bool) {
		t.Helper()
		result, err := s.SuggestInline(ctx, target, query, true, false)
		if err != nil || len(result.Proposals) != 0 {
			t.Fatal("unexpected automatic result", err)
		}
		if result.Suppressed == show {
			t.Fatal("the task trigger did not respect the scoped correction")
		}
		if show && (len(result.Matches) != 1 || result.Matches[0].ID != "ocr") || !show && len(result.Matches) != 0 {
			t.Fatal("corrections were stale or used outside their project")
		}
	}
	correct(a, []string{})
	correct(b, []string{"skill"})
	check(a, false)
	check(sibling, false)
	inspected, err := s.InspectSuggestions(ctx, sibling, query, false)
	if err != nil || inspected.CorrectionCount != 1 || len(inspected.Matches) != 0 || store.correctionReads != 1 {
		t.Fatal("chats in one project should reuse the same fitted corrections", err)
	}
	s.SetIntentModel(intent.Bundled())
	check(a, false)
	if store.correctionReads != 2 {
		t.Fatal("model replacement did not rebuild the project classifier")
	}
	check(b, true)
	check(a, false)
	check(SuggestionScope{}, true)
	check(a, false)
	correct(sibling, []string{"skill"})
	check(a, true)
	correct(sibling, []string{})
	check(a, false)
	if err := s.ClearIntentCorrections(ctx, a); err != nil {
		t.Fatal(err)
	}
	check(sibling, true)
}

func TestSuggestInlineRejectsChangesDuringDiscovery(t *testing.T) {
	for _, action := range []string{"save", "correct", "cancel", "replace-model"} {
		t.Run(action, func(t *testing.T) {
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			s, _ := newInlineTestService(t)
			scope := SuggestionScope{}
			const draft = "I prefer green tea."
			// App discovery runs after extracting proposals. Interleave a
			// write at that point without depending on the scheduler.
			want := persistence.ErrMemoryChanged
			s.SetSuggestionApps(catalogHook(func() {
				var err error
				switch action {
				case "replace-model":
					s.SetIntentModel(intent.Bundled())
				case "save":
					_, err = s.SaveMemory(ctx, scope, persistence.Memory{Scope: "global", Text: draft})
				case "correct":
					err = s.CorrectIntent(ctx, scope, persistence.IntentCorrection{Text: draft, Kinds: []string{}})
				case "cancel":
					want = context.Canceled
					cancel()
				}
				if err != nil {
					t.Fatal(err)
				}
			}))
			got, err := s.SuggestInline(ctx, scope, draft, true, true)
			if !errors.Is(err, want) || len(got.Proposals)+len(got.Matches)+got.MemoryCount != 0 {
				t.Fatal("stale or canceled result escaped", err)
			}
		})
	}
}

func TestInlineRequiresInstalledModel(t *testing.T) {
	s, store := newInlineTestService(t)
	s.SetIntentModel(nil)
	s.SetSuggestionApps(catalogHook(func() { t.Fatal("queried catalog without an installed model") }))
	for _, flags := range [][2]bool{{true, true}, {true, false}, {false, true}} {
		got, err := s.SuggestInline(t.Context(), SuggestionScope{}, "I prefer green tea.", flags[0], flags[1])
		if err != nil || len(got.Matches)+len(got.Proposals)+got.MemoryCount != 0 {
			t.Fatal(got, err)
		}
	}
	if store.memoryReads+store.correctionReads != 0 {
		t.Fatal("read personal data before installation")
	}
}
