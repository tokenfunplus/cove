package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/retrieval"
)

type desktopSearchFixture struct {
	desktopTestChat
	calls        int
	beforeReturn func()
	removed      bool
}

func (f *desktopSearchFixture) LocalModels() ([]localmodels.Status, error) {
	if f.removed {
		return nil, nil
	}
	return f.desktopTestChat.LocalModels()
}

func (f *desktopSearchFixture) SearchDesktopDocument(ctx context.Context, model string, file documents.Input, query string) (retrieval.Results, error) {
	f.calls++
	if f.beforeReturn != nil {
		defer f.beforeReturn()
	}
	if file.Name == "input.md" {
		return retrieval.Results{}, documents.ErrInvalidDocument
	}
	if file.Name != "input.pdf" || string(file.Data) != "test" || query != "query" || model != localmodels.EmbeddingID {
		return retrieval.Results{}, errors.New("internal details")
	}
	return retrieval.Results{Hits: []retrieval.Hit{
		{Text: "one", Score: 0.75, Source: documents.Snapshot{Name: "private", Sections: []documents.Section{{ID: "P2", Text: "private"}}}},
		{Text: "two", Score: 0.5, Source: documents.Snapshot{Sections: []documents.Section{{ID: "P3"}, {ID: "P4"}}}},
	}}, nil
}

func TestDesktopSearchPermissionInputAndResponse(t *testing.T) {
	f := &desktopSearchFixture{}
	s := NewServer(Config{Chat: f, Features: &Features{ModelCatalog: f, DesktopSearch: f}})
	pair := func(caps ...string) string {
		info, code, err := s.desktopAccess.Issue("Search", caps...)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { s.desktopAccess.Revoke(info.ID) })
		token, ok := s.desktopAccess.Redeem(code)
		if !ok {
			t.Fatal("could not redeem test grant")
		}
		return token
	}
	authorized := pair("search")
	post := func(token, body string, want int) string {
		t.Helper()
		r := httptest.NewRequest("POST", desktopPrefix+"search", strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+token)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		s.desktopOperation("search", s.desktopSearch)(w, r)
		if w.Code != want {
			t.Fatalf("status got %d want %d", w.Code, want)
		}
		if strings.Contains(w.Body.String(), "private") || strings.Contains(w.Body.String(), "internal details") {
			t.Fatal("exposed source metadata or internal error")
		}
		return w.Body.String()
	}
	payload := `{"model_id":"` + localmodels.EmbeddingID + `","name":"notes.PDF","data_base64":"dGVzdA==","query":"query"}`
	post(pair(), payload, 403)
	post(pair("ocr"), payload, 403)
	post(authorized, strings.Replace(payload, localmodels.EmbeddingID, localmodels.ChatID, 1), 422)
	post(authorized, strings.Replace(payload, localmodels.EmbeddingID, localmodels.MultilingualEmbeddingID, 1), 422)
	for _, invalid := range []string{
		strings.Replace(payload, "notes.PDF", "../file.md", 1),
		strings.Replace(payload, "notes.PDF", "file.covecontext", 1),
		strings.Replace(payload, "dGVzdA==", "invalid", 1),
		strings.Replace(payload, `"query":"query"`, `"query":" "`, 1),
		strings.Replace(payload, `"query":"query"`, `"query":"`+strings.Repeat("a", 401)+`"`, 1),
		strings.Replace(payload, "{", `{"document_ids":["private"],`, 1),
	} {
		post(authorized, invalid, 400)
	}
	if f.calls != 0 {
		t.Fatal("invalid requests reached search")
	}
	output := post(authorized, payload, 200)
	var result struct{ Matches []desktopMatch }
	if err := json.Unmarshal([]byte(output), &result); err != nil || len(result.Matches) != 2 || result.Matches[0] != (desktopMatch{"one", 0.75, 2}) || result.Matches[1].Page != 0 {
		t.Fatal("unexpected search response", err)
	}
	post(authorized, strings.Replace(payload, "notes.PDF", "unreadable.txt", 1), 502)
	post(authorized, strings.Replace(payload, "notes.PDF", "bad.md", 1), 400)
	f.beforeReturn = func() { f.removed = true }
	if body := post(authorized, strings.Replace(payload, "notes.PDF", "unreadable.txt", 1), 422); !strings.Contains(body, `"code":"model_unavailable"`) {
		t.Fatal("expected a missing model error when the embedding model disappeared during search")
	}
	f.removed = false
	for _, name := range []string{"bad.md", "notes.PDF"} {
		token := pair("search")
		grant, ok := s.desktopAccess.Authorize(token)
		if !ok {
			t.Fatal("missing grant")
		}
		f.beforeReturn = func() { s.desktopAccess.Revoke(grant.ID) }
		body := post(token, strings.Replace(payload, "notes.PDF", name, 1), 401)
		if !strings.Contains(body, `"code":"disconnected"`) || strings.Contains(body, `"matches"`) {
			t.Fatal("expected a disconnection error without search output")
		}
	}
}
