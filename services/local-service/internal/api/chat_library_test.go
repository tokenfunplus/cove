package api

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/library"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestChatLibrarySessionAndVersions(t *testing.T) {
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := chat.NewServiceWithSettings(store, nil, nil, store)
	server := NewServer(Config{Library: library.New(store, service), LaunchToken: "launch-token", Chat: service})
	token, csrf := launchBrowserSession(t, server)
	call := func(method, path string, body any, session, mutation bool) *httptest.ResponseRecorder {
		t.Helper()
		data, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(method, "http://127.0.0.1:47123/api/"+path, bytes.NewReader(data))
		r.Header.Set("Origin", "http://127.0.0.1:47123")
		r.Header.Set("Content-Type", "application/json")
		if session {
			r.Header.Set("X-Cove-Session-Token", token)
		}
		if mutation {
			r.Header.Set("X-Cove-CSRF-Token", csrf)
		}
		w := httptest.NewRecorder()
		server.Handler().ServeHTTP(w, r)
		return w
	}
	for _, path := range []string{"chat-library", "temporary-chat"} {
		if w := call("POST", path, nil, false, false); w.Code != 401 {
			t.Fatal("anonymous command", path, w.Code)
		}
		if w := call("POST", path, nil, true, false); w.Code != 403 {
			t.Fatal("missing CSRF", path, w.Code)
		}
	}
	if w := call("GET", "chat-library", nil, false, false); w.Code != 401 {
		t.Fatal("anonymous listing", w.Code)
	}
	if w := call("POST", "temporary-chat", map[string]any{"turns": []string{"Q", "A"}}, true, true); w.Code != 400 {
		t.Fatal("invalid transcript", w.Code)
	}
	item := persistence.LibraryItem{Kind: "canvas", Title: "Draft", Body: "Only the first revision"}
	w := call("POST", "chat-library", item, true, true)
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &item) != nil || item.Revision != 1 {
		t.Fatal("creation", w.Code)
	}
	if w := call("GET", "chat-library", nil, true, false); w.Code != 200 || bytes.Contains(w.Body.Bytes(), []byte(item.Body)) || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("unsafe listing", w.Code)
	}
	if w := call("GET", "chat-library/"+item.ID+"/versions", nil, true, false); w.Code != 200 || !bytes.Contains(w.Body.Bytes(), []byte(item.Body)) {
		t.Fatal("missing revision")
	}
	item.Body = "Next"
	if w := call("POST", "chat-library", item, true, true); w.Code != 200 {
		t.Fatal("update failed")
	}
	if w := call("POST", "chat-library", item, true, true); w.Code != 409 {
		t.Fatal("stale write accepted")
	}
	if w := call("DELETE", "chat-library/"+item.ID, map[string]int{"revision": 2}, true, true); w.Code != 200 {
		t.Fatal("delete failed")
	}
	if w := call("GET", "chat-library/"+item.ID+"/versions", nil, true, false); w.Code != 409 {
		t.Fatal("deleted version returned")
	}
}

func TestStudioInputRequiresOneObject(t *testing.T) {
	for _, body := range []string{`{"model":"local"}{}`, `{"model":"local","system":"unexpected"}`, `{"model":"local"}garbage`} {
		r := httptest.NewRequest("POST", "/", bytes.NewBufferString(body))
		var input struct {
			Model string `json:"model"`
		}
		if validJSONBody(r, &input) {
			t.Fatal("unexpected fields or extra data accepted")
		}
	}
}
