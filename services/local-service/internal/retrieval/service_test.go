package retrieval

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type fixtureEngine struct{}

func (fixtureEngine) Installed(string) bool { return true }
func (fixtureEngine) Embed(_ context.Context, texts []string) ([][]float32, error) {
	result := make([][]float32, len(texts))
	for i, text := range texts {
		result[i] = make([]float32, 512)
		if strings.Contains(text, "orchard") {
			result[i][0] = 1
		} else {
			result[i][1] = 1
		}
	}
	return result, nil
}

type multilingualFixtureEngine struct{ fixtureEngine }

func (engine multilingualFixtureEngine) EmbedModel(ctx context.Context, id string, texts []string) ([][]float32, error) {
	if id != localmodels.MultilingualEmbeddingID {
		return nil, errors.New("unexpected embedding target")
	}
	return engine.Embed(ctx, texts)
}

func TestEmbeddingModelsKeepIndependentIndexProvenance(t *testing.T) {
	ctx := context.Background()
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	bge := New(store, multilingualFixtureEngine{})
	qwen, err := bge.WithModel(localmodels.MultilingualEmbeddingID)
	if err != nil {
		t.Fatal(err)
	}
	first, err := documents.Parse(ctx, documents.Input{Name: "first.txt", Data: []byte("orchard apples")})
	if err != nil {
		t.Fatal(err)
	}
	second, err := documents.Parse(ctx, documents.Input{Name: "second.txt", Data: []byte("orchard oranges")})
	if err != nil {
		t.Fatal(err)
	}
	if err := bge.Import(ctx, first); err != nil {
		t.Fatal(err)
	}
	if err := qwen.Import(ctx, second); err != nil {
		t.Fatal(err)
	}
	if _, err := qwen.Search(ctx, []string{first.ID, second.ID}, "orchard"); err == nil {
		t.Fatal("mixed indexes in one query")
	}
	result, err := qwen.Search(ctx, []string{second.ID}, "orchard")
	if err != nil || len(result.Hits) != 1 || result.ModelSHA256 != qwen.ModelHash() {
		t.Fatalf("unexpected scoped search result: %#v, %v", result, err)
	}
	if err := qwen.Selected(ctx, []Selection{result.Hits[0].Selection}, func(prepared []documents.Prepared) error {
		if len(prepared) != 1 || prepared[0].Retrieval.ModelID != localmodels.MultilingualEmbeddingID {
			t.Fatal("attachment lost its embedding model provenance")
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := store.ClearModelIndexes(ctx, qwen.ModelHash()); err != nil {
		t.Fatal(err)
	}
	if _, err := bge.Search(ctx, []string{first.ID}, "orchard"); err != nil {
		t.Fatal("removing Qwen indexes broke BGE search:", err)
	}
	if original, err := store.ReadLocalDocument(ctx, second.ID); err != nil || string(original.Data) != string(second.Data) {
		t.Fatal("removing an index changed its original document")
	}
}

func TestCanceledLibraryOperationNeverRuns(t *testing.T) {
	service := New(nil, fixtureEngine{})
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	for range 100 {
		called := false
		err := service.Exclusive(ctx, func() error { called = true; return nil })
		if called || !errors.Is(err, context.Canceled) {
			t.Fatal("already canceled library operation was admitted")
		}
	}
}
func TestSelectedScopeCitationsDeletionAndReindex(t *testing.T) {
	ctx := context.Background()
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := New(store, fixtureEngine{})
	first, _ := documents.Parse(ctx, documents.Input{Name: "garden.txt", Data: []byte("orchard apples\n" + strings.Repeat("watering instructions ", 30))})
	second, _ := documents.Parse(ctx, documents.Input{Name: "private.txt", Data: []byte("orchard unrelated private source")})
	if err = service.Import(ctx, first); err != nil {
		t.Fatal(err)
	}
	if err = service.Import(ctx, second); err != nil {
		t.Fatal(err)
	}
	result, err := service.Search(ctx, []string{first.ID}, "orchard fruit")
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Hits) == 0 {
		t.Fatal("missing search results")
	}
	for _, hit := range result.Hits {
		if hit.DocumentID != first.ID {
			t.Fatal("searched an unselected document")
		}
		for _, section := range hit.Source.Sections {
			found := false
			for _, original := range first.Sections {
				if original == section {
					found = true
				}
			}
			if !found {
				t.Fatal("citation does not point to original text")
			}
		}
	}
	if err = service.Selected(ctx, []Selection{{DocumentID: first.ID, Ordinal: 0}}, func(sources []documents.Prepared) error {
		if len(sources) != 1 || string(sources[0].Data) != string(first.Data) {
			t.Fatal("lost original bytes")
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err = store.DeleteLocalDocument(ctx, first.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = service.Search(ctx, []string{first.ID}, "orchard"); err == nil {
		t.Fatal("searched a deleted document")
	}
	if err = service.Selected(ctx, []Selection{{DocumentID: first.ID, Ordinal: 0}}, func([]documents.Prepared) error { return nil }); err == nil {
		t.Fatal("prepared a deleted source")
	}
	if err = store.ClearLocalIndexes(ctx); err != nil {
		t.Fatal(err)
	}
	items, _ := store.ListLocalDocuments(ctx)
	if len(items) != 1 || items[0].Chunks != 0 {
		t.Fatal("index removal lost documents or retained vectors")
	}
	if err = store.ClearChatData(ctx); err != nil {
		t.Fatal(err)
	}
	items, _ = store.ListLocalDocuments(ctx)
	if len(items) != 0 {
		t.Fatal("clearing data retained library sources")
	}
}

func TestChunkBoundsPreserveOriginalSectionIDs(t *testing.T) {
	source := documents.Snapshot{ID: "fixture", Sections: []documents.Section{{ID: "P3", Text: strings.Repeat("word ", 600)}, {ID: "P7", Text: "ending"}}}
	chunks := Chunks(source)
	if len(chunks) < 2 {
		t.Fatal("long section was not split")
	}
	for _, chunk := range chunks {
		if len([]rune(chunk.Text)) > 320 {
			t.Fatal("chunk exceeds model input budget")
		}
		if len(chunk.Sections) == 0 {
			t.Fatal("chunk lost page identity")
		}
	}
}

func TestSearchDeduplicatesOriginalSectionsAndAllowsAnEmptyFilteredResult(t *testing.T) {
	ctx := context.Background()
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := New(store, fixtureEngine{})
	long, _ := documents.Parse(ctx, documents.Input{Name: "long.txt", Data: []byte(strings.Repeat("orchard ", 300))})
	other, _ := documents.Parse(ctx, documents.Input{Name: "other.txt", Data: []byte("orchard different passage")})
	for _, source := range []documents.Prepared{long, other} {
		if err := service.Import(ctx, source); err != nil {
			t.Fatal(err)
		}
	}
	result, err := service.Search(ctx, []string{long.ID, other.ID}, "orchard")
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Hits) != 2 {
		t.Fatalf("duplicate source sections used result slots: %d", len(result.Hits))
	}
	if result.Hits[1].DocumentID != other.ID {
		t.Fatal("distinct passage was crowded out")
	}
	filtered, err := service.SearchAbove(ctx, []string{long.ID, other.ID}, "unrelated", 0.5)
	if err != nil || len(filtered.Hits) != 0 {
		t.Fatal("irrelevant passages survived the filter", err)
	}
	if _, err = service.SearchAbove(ctx, []string{long.ID}, "orchard", 1.1); err == nil {
		t.Fatal("invalid filter accepted")
	}
	if err = service.Selected(ctx, []Selection{result.Hits[1].Selection}, func(sources []documents.Prepared) error {
		if sources[0].Sections[0] != other.Sections[0] {
			t.Fatal("dedup changed source selection")
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

type rankFixture struct {
	fixtureEngine
	fail  bool
	calls int
}

func (r *rankFixture) Rerank(_ context.Context, _ string, passages []string) ([]localmodels.Rank, error) {
	r.calls++
	if r.fail || len(passages) != 2 {
		return nil, errors.New("unavailable")
	}
	return []localmodels.Rank{{Index: 1, Score: 0.8}, {Index: 0, Score: 0.2}}, nil
}

func TestOptionalRerankKeepsOriginalCitationsAndScores(t *testing.T) {
	ctx := t.Context()
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	engine := &rankFixture{}
	service := New(store, engine)
	var ids []string
	for _, v := range []string{"orchard", "apple"} {
		source, err := documents.Parse(ctx, documents.Input{Name: v + ".txt", Data: []byte(v)})
		if err != nil {
			t.Fatal(err)
		}
		if err = service.Import(ctx, source); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, source.ID)
	}
	first, err := service.SearchRanked(ctx, ids, "orchard", 0, true)
	if err != nil || len(first.Hits) != 2 || !first.Reranked || first.RerankUnavailable || first.Hits[0].DocumentID != ids[1] || first.Hits[0].Score != 0 || first.Hits[1].Score != 1 {
		t.Fatal("reranking lost provenance or replaced the embedding score", err)
	}
	filtered, err := service.SearchRanked(ctx, ids, "orchard", 0.5, true)
	if err != nil || len(filtered.Hits) != 1 || filtered.Hits[0].DocumentID != ids[0] || filtered.Reranked || filtered.RerankUnavailable || engine.calls != 1 {
		t.Fatal("reranker bypassed the cutoff", err)
	}
	engine.fail = true
	fallback, err := service.SearchRanked(ctx, ids, "orchard", 0, true)
	if err != nil || len(fallback.Hits) != 2 || fallback.Reranked || !fallback.RerankUnavailable || fallback.Hits[0].DocumentID != ids[0] {
		t.Fatal("unavailable ranker should retain search results", err)
	}
}
