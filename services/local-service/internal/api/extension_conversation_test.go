package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestChromeConversationRollback(t *testing.T) {
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := chat.NewService(store, nil, nil)
	file := &faultyGrantFile{ExtensionGrantFile: persistence.ExtensionGrantFile{Root: t.TempDir()}}
	server := NewServer(Config{Chat: service, Store: store, ExtensionGrants: file, ExtensionPort: 47123})
	handler := server.extensionHandler()

	post := func(ctx context.Context, route, token string, want int) string {
		t.Helper()
		body := "{}"
		if route == "pair" {
			code, err := server.extensionAccess.IssueCode()
			if err != nil {
				t.Fatal(err)
			}
			body = `{"remember":true,"code":"` + code + `"}`
		}
		req := httptest.NewRequestWithContext(ctx, "POST", extensionPrefix+route, strings.NewReader(body))
		req.Header.Set("Origin", extensionOrigin)
		req.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s returned %d, want %d", route, w.Code, want)
		}
		var response struct{ ID, Token string }
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		if want != http.StatusCreated && (response.ID != "" || response.Token != "") {
			t.Fatal("failed operation returned a conversation or grant")
		}
		if route == "pair" {
			return response.Token
		}
		return response.ID
	}
	checkHistory := func(ids ...string) {
		t.Helper()
		history, err := service.ListConversations(t.Context(), false)
		if err != nil {
			t.Fatal(err)
		}
		if len(history) != len(ids) {
			t.Fatalf("got %d conversations, want %d", len(history), len(ids))
		}
		for _, id := range ids {
			if view, err := service.ReadConversation(t.Context(), id); err != nil || view.Kind != "browser" {
				t.Fatal("extension conversation was lost or has the wrong kind", err)
			}
		}
		for _, item := range history {
			if item.Kind != "browser" {
				t.Fatal("extension conversation is missing its history type")
			}
		}
	}

	token := post(t.Context(), "pair", "", http.StatusCreated)
	grant, ok := server.extensionAccess.Authorize(token)
	if !ok {
		t.Fatal("missing original grant")
	}
	checkHistory(grant.ConversationID)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	file.onSaveFailure = cancel
	post(ctx, "threads", token, http.StatusConflict)
	checkHistory(grant.ConversationID)
	file.onSaveFailure = nil
	thread := post(t.Context(), "threads", token, http.StatusCreated)
	if !server.extensionAccess.OwnsThread(grant, thread) {
		t.Fatal("successful thread was not retained")
	}
	checkHistory(grant.ConversationID, thread)

	file.blocked = true
	post(t.Context(), "pair", "", http.StatusInternalServerError)
	checkHistory(grant.ConversationID, thread)
	file.blocked = false
	file.onSaveFailure = func() {}
	post(t.Context(), "pair", "", http.StatusInternalServerError)
	checkHistory(grant.ConversationID, thread)
	file.onSaveFailure = nil
	replacement, ok := server.extensionAccess.Authorize(post(t.Context(), "pair", "", http.StatusCreated))
	if !ok {
		t.Fatal("missing replacement grant")
	}
	checkHistory(grant.ConversationID, thread, replacement.ConversationID)
}
