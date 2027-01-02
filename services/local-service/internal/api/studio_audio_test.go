package api

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/library"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestStudioAudioSessionAndTimeline(t *testing.T) {
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := chat.NewServiceWithSettings(store, nil, nil, store)
	server := NewServer(Config{Library: library.New(store, service), LaunchToken: "launch-token", Chat: service})
	token, csrf := launchBrowserSession(t, server)
	call := func(method, suffix, body string, session, mutation bool, status int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, "http://127.0.0.1:47123/api/studio/audio"+suffix, strings.NewReader(body))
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
		if w.Code != status || (status < 400 && w.Header().Get("Cache-Control") != "no-store") {
			t.Fatal(method, "unexpected audio response", w.Code, w.Header().Get("Cache-Control"))
		}
		return w
	}
	const body = `{"file":{"name":"Notes.wav","data":"UklGRi4uLi5XQVZF"},"segments":[{"start":0,"end":0.5,"text":"Private"},{"start":1,"end":2,"text":"Notes"}]}`
	call("GET", "", "", false, false, 401)
	call("POST", "", body, false, false, 401)
	call("POST", "", body, true, false, 403)
	for _, invalid := range []string{
		body + "{}",
		`{"segments":null}`,
		`{"segments":[` + strings.Repeat(`{"start":0},`, persistence.MaxAudioSegments) + `{"start":0}]}`,
		strings.Replace(body, `"start":0,`, "", 1),
		strings.Replace(body, `"start":0`, `"start":null`, 1),
		strings.Replace(body, `"start":1`, `"start":0.25`, 1),
		strings.Replace(body, `"end":2`, `"end":2,"unknown":true`, 1),
		strings.Replace(body, "Notes.wav", "Notes.html", 1),
	} {
		call("POST", "", invalid, true, true, 400)
	}
	list := func() []persistence.StudioAudioSummary {
		t.Helper()
		w := call("GET", "", "", true, false, 200)
		var items []persistence.StudioAudioSummary
		if json.Unmarshal(w.Body.Bytes(), &items) != nil || items == nil || bytes.Contains(w.Body.Bytes(), []byte(`"file"`)) || bytes.Contains(w.Body.Bytes(), []byte(`"segments"`)) {
			t.Fatal("expected only recording summaries")
		}
		return items
	}
	if len(list()) != 0 {
		t.Fatal("an invalid save left a recording")
	}
	save := func() persistence.StudioAudioSummary {
		t.Helper()
		var item persistence.StudioAudioSummary
		w := call("POST", "", body, true, true, 200)
		if json.Unmarshal(w.Body.Bytes(), &item) != nil || item.ID == "" || item.Title != "Notes.wav" || item.SegmentCount != 2 || bytes.Contains(w.Body.Bytes(), []byte("Private")) {
			t.Fatal("invalid save summary")
		}
		return item
	}
	item := save()
	if items := list(); len(items) != 1 || items[0] != item {
		t.Fatal("saved recording missing")
	}
	path := "/" + item.ID
	call("GET", path, "", false, false, 401)
	call("DELETE", path, "", true, false, 403)
	w := call("GET", path, "", true, false, 200)
	var expected persistence.StudioAudioInput
	var got persistence.StudioAudio
	if !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") || json.Unmarshal([]byte(body), &expected) != nil ||
		json.Unmarshal(w.Body.Bytes(), &got) != nil || got.StudioAudioSummary != item || !reflect.DeepEqual(got.StudioAudioInput, expected) {
		t.Fatal("saved recording failed to round-trip")
	}
	call("DELETE", path, "", true, true, 204)
	call("GET", path, "", true, false, 404)
	call("DELETE", path, "", true, true, 404)
	other := save()
	if err := service.ClearChatData(t.Context()); err != nil {
		t.Fatal(err)
	}
	call("GET", "/"+other.ID, "", true, false, 404)
}
