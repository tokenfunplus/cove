package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/retrieval"
)

type searchChat struct {
	fakeChat
	localDocuments
	projectLocalChat
	project string
	options retrieval.SearchOptions
	err     error
}

func (c *searchChat) SearchProjectDocumentsWithModel(ctx context.Context, project string, ids []string, q, model string, opts retrieval.SearchOptions) (retrieval.Results, error) {
	c.project = project
	return c.SearchLocalDocumentsWithModel(ctx, ids, q, model, opts)
}

func (c *searchChat) SearchLocalDocumentsWithModel(_ context.Context, ids []string, q, _ string, opts retrieval.SearchOptions) (retrieval.Results, error) {
	c.options = opts
	if c.err != nil {
		return retrieval.Results{}, c.err
	}
	return retrieval.Results{AppliedMode: opts.Mode, Hits: []retrieval.Hit{{MatchedBy: []string{"semantic", "keyword"}}}}, opts.Validate(ids, q)
}

func TestSearchOptionsOnLibraryAndProjectRoutes(t *testing.T) {
	host := &searchChat{}
	server := NewServer(Config{Chat: host, Features: &Features{LocalDocuments: host, ProjectDocuments: host}, LaunchToken: "launch-token"})
	token, csrf := launchBrowserSession(t, server)
	post := func(scope, payload string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:47123/api/local-documents/search"+scope, strings.NewReader(payload))
		r.Header.Set("Origin", "http://127.0.0.1:47123")
		r.Header.Set("X-Cove-Session-Token", token)
		r.Header.Set("X-Cove-CSRF-Token", csrf)
		w := httptest.NewRecorder()
		server.Handler().ServeHTTP(w, r)
		return w
	}
	if w := post("", `{"document_ids":["doc"],"query":"backup"}`); w.Code != 200 || host.options != (retrieval.SearchOptions{}) {
		t.Fatal("the default mode must stay semantic")
	}
	for _, scope := range []string{"", "?project_id=demo"} {
		w := post(scope, `{"document_ids":["doc"],"query":"backup","mode":"hybrid","minimum_similarity":0.3,"rerank":true}`)
		var result retrieval.Results
		if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || json.Unmarshal(w.Body.Bytes(), &result) != nil ||
			host.project != strings.TrimPrefix(scope, "?project_id=") || host.options != (retrieval.SearchOptions{Mode: retrieval.Hybrid, Minimum: 0.3, Rerank: true}) ||
			result.AppliedMode != retrieval.Hybrid || len(result.Hits) != 1 || !slices.Equal(result.Hits[0].MatchedBy, []string{"semantic", "keyword"}) {
			t.Fatal("search did not preserve the scope, mode or hit metadata")
		}
		if w := post(scope, `{"document_ids":["doc"],"query":"backup","mode":"invalid"}`); w.Code != 400 {
			t.Fatal("invalid mode accepted")
		}
		if w := post(scope, `{"document_ids":["doc"],"query":"backup","mode":"approximate"}`); w.Code != 200 || host.options.Mode != retrieval.Approximate {
			t.Fatal("approximate mode did not reach retrieval")
		}
		host.err = persistence.ErrInvalidLocalIndex
		if w := post(scope, `{"document_ids":["doc"],"query":"backup"}`); w.Code != 400 || !strings.Contains(w.Body.String(), `"code":"invalid_local_index"`) {
			t.Fatal("invalid index did not offer repair")
		}
		host.err = nil
	}
}
