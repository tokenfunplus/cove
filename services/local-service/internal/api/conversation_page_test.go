package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestConversationPageAPI(t *testing.T) {
	s, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "pages.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx := t.Context()
	c, err := s.CreateConversation(ctx, "History")
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for i, text := range []string{"Older", "First answer", "Recent", "Last answer"} {
		role := "user"
		if i%2 == 1 {
			role = "assistant"
		}
		m, err := s.AddMessage(ctx, c.ID, persistence.MessageInput{Role: role, Body: text})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, m.ID)
	}
	server := NewServer(Config{LaunchToken: "launch-token", Store: s})
	token, _ := launchBrowserSession(t, server)
	handler := server.Handler()
	get := func(query, session string, status int) string {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:47123/api/conversations/"+c.ID+query, nil)
		if session != "" {
			req.Header.Set("X-Cove-Session-Token", session)
		}
		out := httptest.NewRecorder()
		handler.ServeHTTP(out, req)
		if out.Code != status {
			t.Fatalf("%s: status %d, want %d", query, out.Code, status)
		}
		return out.Body.String()
	}
	get("?turns=1", "", 401)
	get("?turns=1&compact=1", "", 401)
	for _, query := range []string{"?start=0", "?compact=1", "?turns=1&start=0", "?turns=1&compact=2", "?turns=1&compact=1&compact=1", "?turns=1&compact=1&start=-1", "?turns=1&compact=1&start=1&start=2", "?turns=1&compact=1&start=1&around=x", "?turns=1&compact=1&start=2147483648"} {
		get(query, token, 400)
	}
	for _, tc := range []struct {
		suffix   string
		position int
	}{{"", 1}, {"&start=0", 0}, {"&around=" + ids[1], 0}, {"&before=" + ids[2], 0}} {
		body := get("?turns=1&compact=1"+tc.suffix, token, 200)
		var segment conversationViewEnvelope
		if err := json.Unmarshal([]byte(body), &segment); err != nil {
			t.Fatal(err)
		}
		if segment.HistoryTotal != 2 || len(segment.HistoryIndex) != 1 || segment.HistoryIndex[0].Position == nil || *segment.HistoryIndex[0].Position != tc.position || segment.HistoryIndex[0].ID != ids[tc.position*2] || len(segment.Messages) != 2 || strings.Contains(body, ids[(1-tc.position)*2]) {
			t.Fatalf("wrong segment for %s", tc.suffix)
		}
	}
	for _, query := range []string{"?turns=0", "?turns=101", "?turns=-1", "?turns=1&turns=1", "?turns=1&before=", "?around=x", "?turns=1&before=x&around=y", "?turns=1&around=a&around=b", "?turns=1&around=%xx"} {
		get(query, token, 400)
	}
	get("?turns=1&before="+ids[1], token, 404)
	get("?turns=1&around=unknown", token, 404)
	latest := get("?turns=1", token, 200)
	var v conversationViewEnvelope
	if err := json.Unmarshal([]byte(latest), &v); err != nil {
		t.Fatal(err)
	}
	if len(v.Messages) != 2 || v.Messages[0].ID != ids[2] || len(v.HistoryIndex) != 2 || v.HistoryIndex[0].Title != "Older" || v.HistoryBatchCount == nil || *v.HistoryBatchCount != 0 || strings.Contains(latest, "First answer") {
		t.Fatal("initial page returned incomplete index or leaked an earlier answer")
	}
	for _, query := range []string{"?turns=1&before=" + ids[2], "?turns=1&around=" + ids[1]} {
		previous := get(query, token, 200)
		if strings.Contains(previous, "history_index") || strings.Contains(previous, "history_batch_count") || strings.Contains(previous, "Last answer") || !strings.Contains(previous, "First answer") {
			t.Fatal("cursor page exposed unrelated history")
		}
	}
	full := get("", token, 200)
	if !strings.Contains(full, "First answer") || !strings.Contains(full, "Last answer") || strings.Contains(full, "history_index") || get("?turns=100", token, 200) != full {
		t.Fatal("full or short history response changed")
	}
	if !strings.Contains(get("/messages", token, 200), "First answer") {
		t.Fatal("messages endpoint returned only a page")
	}
}
