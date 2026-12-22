package chat

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	intent "github.com/tokenfunplus/cove-intent"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

func TestMemoryScopeAndFrozenGeneration(t *testing.T) {
	ctx := t.Context()
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "memories.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	settings := persistence.Settings{Theme: "system", Locale: "en", ActiveModelSet: []persistence.ActiveModelTarget{{ProviderID: "provider-a", ModelID: "a"}}}
	if err := store.UpdateSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	upstream := &modelStreamsProvider{streams: map[string][]provider.CompletionStream{"a": {
		&fakeStream{events: []provider.Event{{Type: provider.EventDelta, Delta: "Answer"}, {Type: provider.EventCompleted}}},
		&fakeStream{events: []provider.Event{{Type: provider.EventDelta, Delta: "Retry"}, {Type: provider.EventCompleted}}},
	}}}
	s := NewServiceWithSettings(store, fakeProviderProfiles("provider-a"), upstream, store)
	c, err := s.CreateConversation(ctx, "Fixture")
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.CreateConversation(ctx, "Other")
	if err != nil {
		t.Fatal(err)
	}
	scope := SuggestionScope{ConversationID: c.ID}
	entry, err := s.SaveMemory(ctx, scope, persistence.Memory{Scope: "conversation", Text: "My travel budget is 150."})
	if err != nil {
		t.Fatal(err)
	}
	draft, err := s.PrepareMemory(ctx, scope, "owner", entry.ID, entry.Revision)
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.SaveProject(ctx, "", persistence.ProjectInput{Name: "Fixture"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.AddProjectSource(ctx, p.ID, p.Revision, documents.Input{}, "owner", draft.SourceToken); !errors.Is(err, persistence.ErrInvalidProject) {
		t.Fatal("memory became a project source")
	}
	input := SendInput{Body: "My travel budget?", ConversationID: other.ID, ClientRequestID: "memory", WebSourceOwner: "owner", WebSourceTokens: []string{draft.SourceToken}}
	if _, err = s.PreviewGenerationContext(ctx, input); !errors.Is(err, documents.ErrInvalidDocument) {
		t.Fatalf("cross-chat memory accepted: %v", err)
	}
	input.ConversationID = c.ID
	preview, err := s.PreviewGenerationContext(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	started, err := s.StartGenerationBatch(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	waitFileBatch(t, s, started.Batch.ID)
	if err = s.DeleteMemory(ctx, scope, entry.ID, entry.Revision); err != nil {
		t.Fatal(err)
	}
	if _, err = s.PreviewGenerationContext(ctx, input); err == nil {
		t.Fatal("deleted memory reused")
	}
	repeated, err := s.StartGenerationBatch(ctx, input)
	if err != nil || repeated.Batch.ID != started.Batch.ID {
		t.Fatalf("replay lost its snapshot: %v", err)
	}
	if _, err = s.RetryGenerationTarget(ctx, started.Batch.Targets[0].ID, "retry"); err != nil {
		t.Fatal(err)
	}
	waitFileBatch(t, s, started.Batch.ID)
	saved, err := store.GetGenerationBatch(ctx, started.Batch.ID)
	if err != nil || len(saved.Attachments) != 1 || saved.Attachments[0].Memory == nil || saved.Attachments[0].Memory.ID != entry.ID || saved.Attachments[0].Memory.Revision != entry.Revision || !strings.Contains(saved.InputContent, entry.Text) || strings.Contains(saved.InputContent, entry.ID) {
		t.Fatalf("expected saved text with local-only provenance: %v", err)
	}
	calls := upstream.messagesFor("a")
	if len(calls) != 2 || !reflect.DeepEqual(calls[0], preview) || !reflect.DeepEqual(calls[1], preview) {
		t.Fatal("retry lost the reviewed text")
	}
}

type testSuggestionEmbeddings struct {
	batches   []int
	malformed bool
}

func (e *testSuggestionEmbeddings) EmbedModel(ctx context.Context, model string, texts []string) ([][]float32, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	e.batches = append(e.batches, len(texts))
	rows := make([][]float32, len(texts))
	if e.malformed {
		return rows, nil
	}
	for i, text := range texts {
		rows[i] = make([]float32, 512)
		if strings.Contains(text, "receipt") {
			rows[i][0] = 1
		} else {
			rows[i][1] = 1
		}
	}
	return rows, nil
}

func TestSuggestionEmbeddingsBoundedAndFresh(t *testing.T) {
	ctx := t.Context()
	engine := &testSuggestionEmbeddings{}
	var cache suggestionVectors
	catalog := make([]intent.Candidate, 19)
	for i := range catalog {
		catalog[i] = intent.Candidate{Kind: intent.App, ID: fmt.Sprint(i), Name: fmt.Sprint("Local app ", i)}
	}
	catalog[0].Description = "receipt tracker"
	const model = localmodels.MultilingualEmbeddingID
	scores, err := cache.score(ctx, engine, model, "receipt", catalog, cache.revision())
	if err != nil || scores["app:0"] != 1 || scores["app:1"] != 0 || !reflect.DeepEqual(engine.batches, []int{16, 4}) {
		t.Fatalf("unexpected embedding batches: %v, %v", engine.batches, err)
	}
	if _, err = cache.score(ctx, engine, model, "receipt", catalog, cache.revision()); err != nil || engine.batches[2] != 1 {
		t.Fatal("cached user query or missed catalog cache")
	}
	catalog[0].Description = "updated"
	scores, err = cache.score(ctx, engine, model, "receipt", catalog, cache.revision())
	if err != nil || scores["app:0"] != 0 || engine.batches[3] != 2 {
		t.Fatal("stale app index")
	}
	if _, err = cache.score(ctx, engine, localmodels.EmbeddingID, "receipt", catalog, cache.revision()); err != nil || engine.batches[4] != 16 {
		t.Fatal("different models shared an index")
	}
	cache.clear()
	engine.malformed = true
	if _, err = cache.score(ctx, engine, model, "receipt", catalog, cache.revision()); err == nil {
		t.Fatal("accepted invalid vector")
	}
}

type catalogHook func()

func (hook catalogHook) SuggestionApps(context.Context) []intent.Candidate {
	hook()
	return nil
}

func TestSuggestionInvalidationDuringRanking(t *testing.T) {
	ctx := t.Context()
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "ranking.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := NewService(store, nil, nil)
	s.SetIntentModel(intent.Bundled())
	project, err := s.SaveProject(ctx, "", persistence.ProjectInput{Name: "Test project"})
	if err != nil {
		t.Fatal(err)
	}
	c, err := s.CreateProjectConversation(ctx, "", project.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	scope := SuggestionScope{ConversationID: c.ID, ProjectID: project.ID}
	for _, action := range []string{"delete", "move"} {
		entry, err := s.SaveMemory(ctx, scope, persistence.Memory{Scope: "project", Text: "I drink coffee."})
		if err != nil {
			t.Fatal(err)
		}
		// Interleave an actual mutation between loading scoped rows and
		// returning the results without depending on goroutine scheduling.
		s.SetSuggestionApps(catalogHook(func() {
			var err error
			if action == "delete" {
				err = s.DeleteMemory(ctx, scope, entry.ID, entry.Revision)
			} else {
				err = s.MoveProjectConversation(ctx, c.ID, "", c.MembershipRevision)
			}
			if err != nil {
				t.Fatal(err)
			}
		}))
		out, err := s.InspectSuggestions(ctx, scope, "coffee", false)
		if !errors.Is(err, persistence.ErrMemoryChanged) || len(out.Matches) != 0 || len(out.Memories) != 0 {
			t.Fatalf("stale response on %s", action)
		}
	}
}
