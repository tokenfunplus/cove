package persistence

import (
	"context"
	"database/sql"
	"errors"
	"reflect"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

const removeSearchGraphSchema = removeContextPrefixSchema + `
DROP TRIGGER local_graph_model;
DROP TRIGGER local_graph_insert;
DROP TRIGGER local_graph_update;
DROP TRIGGER local_graph_delete;
DROP TRIGGER IF EXISTS project_graph_update;
DROP TABLE local_search_graphs;
DROP TABLE project_search_graphs;`

type graphTestLibrary interface {
	VectorStore
	SaveLocalDocument(context.Context, documents.Prepared, string, string, []LocalChunk) error
}

func graphDocument(t *testing.T) (documents.Prepared, []LocalChunk) {
	t.Helper()
	source, err := documents.Parse(t.Context(), documents.Input{Name: "search.txt", Data: []byte("First\nSecond\nThird")})
	if err != nil {
		t.Fatal(err)
	}
	chunks := make([]LocalChunk, len(source.Sections))
	for i, section := range source.Sections {
		vector := make([]float32, 512)
		vector[i], vector[511] = 0.6, -0.8
		chunks[i] = LocalChunk{DocumentID: source.ID, Ordinal: i, Sections: []string{section.ID}, Text: section.Text, Vector: vector}
	}
	return source, chunks
}

func graphProject(t *testing.T, s *SQLiteStore, source documents.Prepared, name string) Project {
	t.Helper()
	ctx := t.Context()
	project, err := s.SaveProject(ctx, "", ProjectInput{Name: name})
	if err != nil {
		t.Fatal(err)
	}
	project, err = s.AddProjectSource(ctx, project.ID, project.Revision, source)
	if err != nil {
		t.Fatal(err)
	}
	project, err = s.SetProjectSourceUsage(ctx, project.ID, project.Sources[0].ID, project.Revision, "search")
	if err != nil {
		t.Fatal(err)
	}
	return project
}

func checkGraph(t *testing.T, library VectorStore, id string, count int, graph string) VectorIndex {
	t.Helper()
	index, err := library.VectorIndex(t.Context(), id, "model", "v1")
	if err != nil || index.Count != count || index.Stamp == "" || string(index.Graph) != graph {
		t.Fatalf("%T index has %d rows and %d graph bytes, want %d and %d, err=%v", library, index.Count, len(index.Graph), count, len(graph), err)
	}
	return index
}

func checkStaleGraph(t *testing.T, library VectorStore, index VectorIndex) {
	t.Helper()
	index.Graph = []byte("stale")
	if err := library.SaveVectorGraph(t.Context(), index); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("%T stale graph write returned %v", library, err)
	}
	if got, err := library.VectorCandidates(t.Context(), index, []int{0}); err != nil || len(got) != 0 {
		t.Fatalf("%T returned %d stale candidates, err=%v", library, len(got), err)
	}
}

func TestVectorGraphMigrationFrom40(t *testing.T) {
	ctx := t.Context()
	s := projectTestStore(t)
	if _, err := s.db.Exec(removeSearchGraphSchema + "PRAGMA user_version=40"); err != nil {
		t.Fatal(err)
	}
	source, chunks := graphDocument(t)
	project := graphProject(t, s, source, "Existing")
	libraries := []graphTestLibrary{s, s.ProjectLibrary(project.ID)}
	for _, library := range libraries {
		if err := library.SaveLocalDocument(ctx, source, "model", "v1", chunks); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.migrate(); err != nil {
		t.Fatal(err)
	}
	if got := pragmaInt(t, s.db, "user_version"); got != schemaVersion {
		t.Fatalf("schema version = %d", got)
	}
	for _, library := range libraries {
		index := checkGraph(t, library, source.ID, len(chunks), "")
		index.Graph = []byte("cached")
		if err := library.SaveVectorGraph(ctx, index); err != nil {
			t.Fatal(err)
		}
		got, err := library.VectorCandidates(ctx, index, []int{2, 0})
		if err != nil || !reflect.DeepEqual(got, []LocalChunk{chunks[0], chunks[2]}) {
			t.Fatalf("%T migration changed the selected FP32 chunks or their order, err=%v", library, err)
		}
		if err = library.SaveLocalDocument(ctx, source, "model", "v1", chunks); err != nil {
			t.Fatal(err)
		}
		checkGraph(t, library, source.ID, len(chunks), "cached")
	}
}

func TestVectorGraphInvalidationAndStaleWrites(t *testing.T) {
	ctx := t.Context()
	s := projectTestStore(t)
	source, chunks := graphDocument(t)
	project := graphProject(t, s, source, "Search")
	for _, library := range []graphTestLibrary{s, s.ProjectLibrary(project.ID)} {
		var previous VectorIndex
		changed := append([]LocalChunk(nil), chunks...)
		changed[0].Vector = chunks[1].Vector
		for _, rows := range [][]LocalChunk{chunks, changed, changed[:2], changed} {
			if err := library.SaveLocalDocument(ctx, source, "model", "v1", rows); err != nil {
				t.Fatal(err)
			}
			index := checkGraph(t, library, source.ID, len(rows), "")
			index.Graph = []byte("current")
			if err := library.SaveVectorGraph(ctx, index); err != nil {
				t.Fatal(err)
			}
			if previous.ID != "" {
				checkStaleGraph(t, library, previous)
			}
			checkGraph(t, library, source.ID, len(rows), "current")
			previous = index
		}
		if err := library.SaveLocalDocument(ctx, source, "other", "v1", changed); err != nil {
			t.Fatal(err)
		}
		index, err := library.VectorIndex(ctx, source.ID, "other", "v1")
		if err != nil || len(index.Graph) != 0 {
			t.Fatalf("%T reused a graph across models, err=%v", library, err)
		}
		checkStaleGraph(t, library, previous)
	}
}

func TestVectorGraphRollbackOnFailedReindex(t *testing.T) {
	ctx := t.Context()
	s := projectTestStore(t)
	source, chunks := graphDocument(t)
	if err := s.SaveLocalDocument(ctx, source, "model", "v1", chunks); err != nil {
		t.Fatal(err)
	}
	index := checkGraph(t, s, source.ID, len(chunks), "")
	index.Graph = []byte("original")
	if err := s.SaveVectorGraph(ctx, index); err != nil {
		t.Fatal(err)
	}
	// A shortened reindex deletes the tail before validating the replacement row.
	invalid := chunks[0]
	invalid.Vector = nil
	if err := s.SaveLocalDocument(ctx, source, "model", "v1", []LocalChunk{invalid}); err == nil {
		t.Fatal("accepted an invalid replacement row")
	}
	checkGraph(t, s, source.ID, len(chunks), "original")
	got, err := s.VectorCandidates(ctx, index, []int{2})
	if err != nil || !reflect.DeepEqual(got, chunks[2:]) {
		t.Fatal("failed reindex lost the previous generation", err)
	}
}

func TestVectorGraphScopeAndRemoval(t *testing.T) {
	ctx := t.Context()
	s := projectTestStore(t)
	source, chunks := graphDocument(t)
	first := graphProject(t, s, source, "First")
	second := graphProject(t, s, source, "Second")
	a, b := s.ProjectLibrary(first.ID), s.ProjectLibrary(second.ID)
	other := append([]LocalChunk(nil), chunks...)
	other[1].Vector = chunks[2].Vector
	for library, rows := range map[graphTestLibrary][]LocalChunk{s: chunks, a: chunks, b: other} {
		if err := library.SaveLocalDocument(ctx, source, "model", "v1", rows); err != nil {
			t.Fatal(err)
		}
	}
	// Match timestamps so only the project scope distinguishes these two generations.
	if _, err := s.db.Exec(`UPDATE project_source_indexes SET indexed_at=(SELECT indexed_at FROM local_documents WHERE id=?)`, source.ID); err != nil {
		t.Fatal(err)
	}
	cache := func(library VectorStore, name string) VectorIndex {
		t.Helper()
		index := checkGraph(t, library, source.ID, len(chunks), "")
		index.Graph = []byte(name)
		if err := library.SaveVectorGraph(ctx, index); err != nil {
			t.Fatal(err)
		}
		return index
	}
	local, one, two := cache(s, "local"), cache(a, "one"), cache(b, "two")
	checkGraph(t, a, source.ID, len(chunks), "one")
	got, err := a.VectorCandidates(ctx, one, []int{1})
	if err != nil || !reflect.DeepEqual(got, chunks[1:2]) {
		t.Fatal("expected a single candidate from the first project", err)
	}
	got, err = b.VectorCandidates(ctx, two, []int{1})
	if err != nil || !reflect.DeepEqual(got, other[1:2]) {
		t.Fatal("expected a single candidate from the second project", err)
	}
	if _, err := s.SetProjectSourceUsage(ctx, first.ID, first.Sources[0].ID, first.Revision, "always"); err != nil {
		t.Fatal(err)
	}
	if _, err := a.VectorIndex(ctx, source.ID, "model", "v1"); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("unsearchable source retained a graph", err)
	}
	checkStaleGraph(t, a, one)
	checkGraph(t, b, source.ID, len(chunks), "two")
	checkGraph(t, s, source.ID, len(chunks), "local")
	if err := s.DeleteLocalDocument(ctx, source.ID); err != nil {
		t.Fatal(err)
	}
	checkStaleGraph(t, s, local)
	checkGraph(t, b, source.ID, len(chunks), "two")
	if err := s.SaveLocalDocument(ctx, source, "model", "v1", chunks); err != nil {
		t.Fatal(err)
	}
	readded := cache(s, "readded")
	if err := s.ClearModelIndexes(ctx, "model"); err != nil {
		t.Fatal(err)
	}
	checkStaleGraph(t, s, readded)
	checkStaleGraph(t, b, two)
	var remaining int
	if err := s.db.QueryRow(`SELECT (SELECT count(*) FROM local_search_graphs)+(SELECT count(*) FROM project_search_graphs)`).Scan(&remaining); err != nil || remaining != 0 {
		t.Fatal("removed indexes left orphaned graphs", err)
	}
}
