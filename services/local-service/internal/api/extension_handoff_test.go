package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestChromeHandoff(t *testing.T) {
	const origin = "http://127.0.0.1:47123"
	service := &extensionChatFixture{}
	server := NewServer(Config{LaunchToken: "launch-token", Chat: service})
	handler := server.Handler()
	otherSession, otherCSRF := launchBrowserSession(t, server)
	code, _ := server.extensionAccess.IssueCode()
	create := func() (string, error) { return uuid.NewString(), nil }
	token, _ := server.extensionAccess.Redeem(code, create)
	grant, ok := server.extensionAccess.Authorize(token)
	if !ok {
		t.Fatal("missing grant")
	}
	thread, err := server.extensionAccess.NewThread(grant, create)
	if err != nil {
		t.Fatal(err)
	}
	post := func(path, body string, want int) string {
		t.Helper()
		req := httptest.NewRequest(http.MethodPost, origin+extensionPrefix+path, strings.NewReader(body))
		req.Header.Set("Origin", extensionOrigin)
		req.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("extension handoff returned %d, want %d", w.Code, want)
		}
		if want != http.StatusCreated {
			return ""
		}
		var payload map[string]string
		if json.Unmarshal(w.Body.Bytes(), &payload) != nil || len(payload) != 1 ||
			uuid.Validate(payload["handoff_id"]) != nil || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("the extension should receive only one opaque ID")
		}
		return payload["handoff_id"]
	}
	launch := func(id, credential string, want int) url.Values {
		t.Helper()
		query := url.Values{"token": {credential}, "intent": {"extension-handoff"}, "handoff_id": {id}, "conversation_id": {"unrelated"}}
		req := httptest.NewRequest(http.MethodGet, origin+"/launch?"+query.Encode(), nil)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("handoff launch returned %d, want %d", w.Code, want)
		}
		if want != http.StatusSeeOther {
			if w.Header().Get("Location") != "" {
				t.Fatal("invalid handoff returned a session")
			}
			return nil
		}
		location, err := w.Result().Location()
		if err != nil || location.Path != "/" || location.Host != "" || location.RawQuery != "" {
			t.Fatal("handoff must open the local Chat Surface")
		}
		fragment, err := url.ParseQuery(location.Fragment)
		if err != nil || len(fragment) != 3 || fragment.Get("cove-session") == "" {
			t.Fatal("unexpected launch fragment")
		}
		return fragment
	}
	mint := func() string {
		t.Helper()
		value, err := server.security.MintLaunchToken()
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
	const route = "turns/chrome/continue"
	for _, conversation := range []string{grant.ConversationID, thread} {
		service.input.ConversationID = conversation
		service.input.ClientRequestID = conversation + "/request"
		path := route
		if conversation == thread {
			post(route, "", http.StatusNotFound)
			path += "?thread=" + thread
		} else {
			post(route+"?thread="+thread, "", http.StatusNotFound)
		}
		post(route+"?thread=desktop", "", http.StatusNotFound)
		post("turns/other/continue", "", http.StatusNotFound)
		id := post(path, "", http.StatusCreated)
		launch(id, token, http.StatusUnauthorized)
		fragment := launch(id, mint(), http.StatusSeeOther)
		if fragment.Get("intent") != "conversation" || fragment.Get("conversation_id") != conversation {
			t.Fatal("handoff opened the wrong chat")
		}
		launch(id, mint(), http.StatusGone)
	}

	id := post("selection/task", `{"text":"Reviewed excerpt"}`, http.StatusCreated)
	fragment := launch(id, mint(), http.StatusSeeOther)
	if fragment.Get("intent") != "extension-task" || fragment.Get("conversation_id") != grant.ConversationID {
		t.Fatal("task did not open in the default paired chat")
	}
	launch(id, mint(), http.StatusGone)
	session, err := server.security.Session(fragment.Get("cove-session"))
	if err != nil {
		t.Fatal("missing Task Browser Session")
	}
	claim := func(sessionID, csrf string, want int) {
		t.Helper()
		req := httptest.NewRequest(http.MethodPost, origin+"/api/chrome-extension/task", nil)
		req.Header.Set("Origin", origin)
		req.Header.Set("X-Cove-Session-Token", sessionID)
		req.Header.Set("X-Cove-CSRF-Token", csrf)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("task claim returned %d, want %d", w.Code, want)
		}
		if want == http.StatusOK {
			var payload map[string]string
			if json.Unmarshal(w.Body.Bytes(), &payload) != nil || payload["text"] != "Reviewed excerpt" ||
				payload["conversation_id"] != grant.ConversationID || w.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("missing task selection")
			}
		}
	}
	claim(token, "", http.StatusUnauthorized)
	claim(session.ID, "", http.StatusForbidden)
	claim(otherSession, otherCSRF, http.StatusGone)
	claim(session.ID, session.CSRFToken, http.StatusOK)
	claim(session.ID, session.CSRFToken, http.StatusGone)
}
