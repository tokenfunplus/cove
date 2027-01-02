package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/library"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/searchworker"
	"github.com/tokenfunplus/cove/services/local-service/internal/studio"
)

func TestStudioSearchSurface(t *testing.T) {
	ctx := t.Context()
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "studio.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := chat.NewServiceWithSettings(store, nil, nil, store)
	server := NewServer(Config{Library: library.New(store, service), Studio: studio.New(store, nil), LaunchToken: "launch-token", Chat: service})
	token, csrf := launchBrowserSession(t, server)
	call := func(body string, session, mutation bool) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:47123/api/studio/search", strings.NewReader(body))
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
	if call("{}", false, false).Code != 401 || call("{}", true, false).Code != 403 {
		t.Fatal("missing session or CSRF check")
	}
	for _, body := range []string{`{}`, `{"query":"  "}`, `{"query":"alpha","source":"private"}`, `{"query":"alpha","unknown":true}`, `{"query":"alpha"}{}`, `{"query":"` + strings.Repeat("x", 257) + `"}`} {
		if w := call(body, true, true); w.Code != 400 {
			t.Fatal("invalid search accepted", w.Code)
		}
	}

	project, err := store.SaveProject(ctx, "", persistence.ProjectInput{Name: "Design"})
	if err != nil {
		t.Fatal(err)
	}
	save := func(kind, project, title, text string, paused bool) persistence.LibraryItem {
		t.Helper()
		v, e := server.library.SaveLibraryItem(ctx, persistence.LibraryItem{Kind: kind, ProjectID: project, Title: title, Body: text, Paused: paused})
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	canvas := save("canvas", project.ID, "Plan", strings.Repeat("before ", 8000)+" COVE-128 \u30c7\u30fc\u30bf\u30d9\u30fc\u30b9 "+strings.Repeat("after ", 5000), false)
	memory := save("memory", "", "Style", "COVE-1280 \u5e74\u5ea6\u9884\u7b97", false)
	save("memory", "", "COVE-128", "private-paused", true)
	conversation, err := store.CreateConversation(ctx, "Session notes")
	if err != nil {
		t.Fatal(err)
	}
	message, err := store.AddMessage(ctx, conversation.ID, persistence.MessageInput{Role: "assistant", Body: "COVE-1280 covers database and local backups"})
	if err != nil {
		t.Fatal(err)
	}
	search := func(q, source, project string, archived bool) studio.Results {
		t.Helper()
		payload, err := json.Marshal(persistence.StudioQuery{Query: q, Source: source, ProjectID: project, Archived: archived})
		if err != nil {
			t.Fatal(err)
		}
		w := call(string(payload), true, true)
		var results studio.Results
		if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || json.Unmarshal(w.Body.Bytes(), &results) != nil || results.Hits == nil {
			t.Fatal("search response", w.Code, err)
		}
		for _, key := range []string{`"body":`, `"terms":`, "private-paused", "before before before before before before before before before before before"} {
			if bytes.Contains(w.Body.Bytes(), []byte(key)) {
				t.Fatal("search exposed out-of-scope or unbounded content")
			}
		}
		return results
	}
	res := search("COVE-128", "all", "", false)
	if !res.RankingUnavailable || len(res.Hits) != 2 || res.Hits[0].MessageID != message.ID || res.Hits[1].ID != memory.ID {
		t.Fatal("literal-only search lost scope or navigation")
	}
	if got := search("SESSION", "chat", "", false); len(got.Hits) != 1 || got.Hits[0].ID != conversation.ID || got.Hits[0].MessageID != "" {
		t.Fatal("title lookup failed")
	}
	if err := store.SetConversationArchived(ctx, conversation.ID, true); err != nil {
		t.Fatal(err)
	}
	if len(search("COVE-128", "chat", project.ID, false).Hits) != 0 || len(search("COVE-128", "chat", project.ID, true).Hits) != 1 {
		t.Fatal("archive crossover")
	}
	recording, err := store.SaveStudioAudio(ctx, persistence.StudioAudioInput{
		File: documents.Input{Name: "interview.wav", Data: []byte("RIFF....WAVEfmt ")},
		Segments: []persistence.AudioSegment{
			{Start: 0, End: 1, Text: "Orchard opening"},
			{Start: 2.25, End: 3.5, Text: "Orchard closing \u65e5\u672c\u8a9e \u7d22\u5f15"},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if got := search("orchard", "all", project.ID, true); len(got.Hits) != 2 ||
		got.Hits[0].ID != recording.ID || got.Hits[0].Kind != "audio" || got.Hits[0].StudioTiming == nil ||
		got.Hits[1].StudioTiming == nil || got.Hits[1].ID != recording.ID || got.Hits[1].SegmentIndex != 1 ||
		got.Hits[1].Start != 2.25 || got.Hits[1].End != 3.5 {
		t.Fatal("independent transcript hits lost their timestamps")
	}
	first := call(`{"query":"interview","source":"audio"}`, true, true).Body.String()
	if strings.Count(first, `"segment_index":0`) != 1 || !strings.Contains(first, `"start":0`) ||
		strings.Contains(first, `"segment_index":1`) || strings.Contains(first, `"data":`) {
		t.Fatal("recording title must match once at the first passage without audio bytes")
	}
	if len(search("orchard", "chat", "", false).Hits) != 0 {
		t.Fatal("recording leaked into chat filter")
	}

	t.Run("bundled multilingual worker", func(t *testing.T) {
		worker := os.Getenv("COVE_TEST_SEARCH_WORKER")
		if worker == "" {
			t.Skip("set COVE_TEST_SEARCH_WORKER for Rust integration")
		}
		server.studio = studio.New(store, searchworker.NewStudio(worker))
		ranked := search("COVE-128", "all", project.ID, true)
		if ranked.RankingUnavailable || len(ranked.Hits) != 3 || ranked.Hits[0].ID != canvas.ID || ranked.Hits[0].MatchedBy != "exact" || ranked.Hits[0].Revision != canvas.Revision || !strings.Contains(ranked.Hits[0].Excerpt, "COVE-128") || utf8.RuneCountInString(ranked.Hits[0].Excerpt) > 402 {
			t.Fatal("exact ID must outrank near matches across sources")
		}
		wide := save("memory", "", "Shipping", "Don\u2019t forget \uff23\uff2f\uff36\uff25\uff0d\uff12\uff15\uff16", false)
		for _, tc := range []struct{ query, match string }{{"COVE-256", "exact"}, {"don't", "keyword"}} {
			got := search(tc.query, "memory", "", false)
			if got.RankingUnavailable || len(got.Hits) != 1 || got.Hits[0].ID != wide.ID || got.Hits[0].MatchedBy != tc.match {
				t.Errorf("missing normalized match for %q", tc.query)
			}
		}
		for _, tc := range []struct{ query, kind, id string }{
			{"\u9884\u7b97", "memory", memory.ID},
			{"\u30c7\u30fc\u30bf\u30d9\u30fc\u30b9", "canvas", canvas.ID},
			{"database backups", "chat", conversation.ID},
			{"\u7d22\u5f15", "audio", recording.ID},
			{"\u65e5\u672c\u8a9e", "audio", recording.ID},
		} {
			got := search(tc.query, tc.kind, project.ID, true)
			if got.RankingUnavailable || len(got.Hits) != 1 || got.Hits[0].ID != tc.id || (tc.kind == "chat" && got.Hits[0].MatchedBy != "keyword") {
				t.Fatal("multilingual search failed", tc.kind)
			}
		}
	})
	if err := store.DeleteStudioAudio(ctx, recording.ID); err != nil || len(search("orchard", "audio", "", false).Hits) != 0 {
		t.Fatal("deleted recording is still searchable", err)
	}
}
