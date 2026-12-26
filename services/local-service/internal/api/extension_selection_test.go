package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestChromeSelectionActions(t *testing.T) {
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	service := chat.NewService(store, nil, nil)
	server := NewServer(Config{Store: store, Chat: service})
	code, err := server.extensionAccess.IssueCode()
	if err != nil {
		t.Fatal(err)
	}
	chatView, err := service.CreateBrowserConversation(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	token, err := server.extensionAccess.Redeem(code, func() (string, error) { return chatView.ID, nil })
	if err != nil {
		t.Fatal(err)
	}
	handler := server.extensionHandler()
	post := func(path, body string, want int) []byte {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, extensionPrefix+"selection/"+path, strings.NewReader(body))
		r.Header.Set("Origin", extensionOrigin)
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s returned %d, want %d", path, w.Code, want)
		}
		return w.Body.Bytes()
	}

	for _, path := range []string{"memory", "task"} {
		for _, body := range []string{
			`{"text":" "}`, `{"text":"a\u0000b"}`, `{"text":"body"}{}`,
			`{"text":"body","id":"existing"}`, `{"text":"body","scope":"project"}`,
			`{"text":"body","url":"https://example.org"}`, `{"text":"body","steps":["recall"]}`,
			`{"text":"` + strings.Repeat("x", 6001) + `"}`,
			`{"text":"x"}` + strings.Repeat(" ", 64<<10),
		} {
			post(path, body, http.StatusBadRequest)
		}
	}
	post("memory", `{"text":"`+strings.Repeat("\U0001f4da", 1001)+`"}`, http.StatusBadRequest)
	const body = `{"text":"  revised\ntext  "}`
	if result := post("memory", body, http.StatusNoContent); len(result) != 0 {
		t.Fatal("A memory write must not expose library data")
	}
	var reply map[string]string
	if err := json.Unmarshal(post("task", body, http.StatusCreated), &reply); err != nil {
		t.Fatal(err)
	}
	if len(reply) != 1 || reply["handoff_id"] == "" {
		t.Fatal("Chrome should receive only an opaque handoff ID")
	}
	kind, id, ok := server.extensionAccess.OpenHandoff(reply["handoff_id"], "session")
	if !ok || kind != "task" || id != chatView.ID {
		t.Fatal("The task must belong to the paired conversation")
	}
	task, ok := server.extensionAccess.ClaimTask("session")
	if !ok || task.Text != "revised\ntext" {
		t.Fatal("The task must contain only the reviewed selection")
	}
	items, err := service.Library(t.Context(), "", "memory")
	if err != nil || len(items) != 1 || items[0].ProjectID != "" || items[0].Body != task.Text || items[0].Title != "revised text" {
		t.Fatal("Only the reviewed memory should appear in Studio")
	}
	view, err := service.ReadConversation(t.Context(), chatView.ID)
	if err != nil || len(view.Messages) != 0 {
		t.Fatal("Selection actions must not submit a chat turn")
	}
	if err := server.extensionAccess.Revoke(); err != nil {
		t.Fatal(err)
	}
	post("memory", body, http.StatusUnauthorized)
	post("task", body, http.StatusUnauthorized)
}
