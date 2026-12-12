package api

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestBrowserCaptureRequiresPairedReviewAndScopedDestination(t *testing.T) {
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	now := time.Now()
	server := NewServer(Config{Store: store, Clock: func() time.Time { return now }, LaunchToken: "initial-browser"})
	handler := server.Handler()
	token, csrf := launchBrowserSessionForCapture(t, server, "initial-browser")
	code, err := server.extensionAccess.IssueCode()
	if err != nil {
		t.Fatal(err)
	}
	grant, err := server.extensionAccess.Redeem(code, func() (string, error) { return uuid.NewString(), nil })
	if err != nil {
		t.Fatal(err)
	}
	const origin = "http://127.0.0.1:47123"
	destination, err := store.CreateConversation(t.Context(), "Book fair")
	if err != nil {
		t.Fatal(err)
	}
	second, err := store.CreateConversation(t.Context(), "Identical title avoided by ID")
	if err != nil {
		t.Fatal(err)
	}
	source := browserCapture{1, uuid.NewString(), "mind-map", "  Keep the quoted spacing.\nDecide after rehearsal.  ", "notes.example", "https://notes.example/agenda"}
	var launched string
	var openCalls int
	server.captures.open = func(ctx context.Context, address string) error { openCalls++; launched = address; return nil }
	call := func(method, path, sourceOrigin, auth, proof string, payload any, want int) *httptest.ResponseRecorder {
		t.Helper()
		var raw []byte
		if payload != nil {
			raw, _ = json.Marshal(payload)
		}
		r := httptest.NewRequest(method, origin+path, strings.NewReader(string(raw)))
		r = r.WithContext(context.WithValue(r.Context(), http.LocalAddrContextKey, &net.TCPAddr{IP: net.ParseIP("127.0.0.1"), Port: 47123}))
		r.Header.Set("Origin", sourceOrigin)
		if strings.HasPrefix(path, extensionPrefix) {
			r.Header.Set("Authorization", "Bearer "+auth)
		} else {
			r.Header.Set("X-Cove-Session-Token", auth)
			r.Header.Set("X-Cove-CSRF-Token", proof)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s returned %d, want %d (%s)", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	stage := extensionPrefix + "browser-captures"
	path := "/api/browser-captures/" + source.ID
	call("POST", stage, "https://example.com", grant, "", source, 403)
	call("POST", stage, extensionOrigin, token, "", source, 401)
	ack := call("POST", stage, extensionOrigin, grant, "", source, 200)
	var receipt map[string]string
	if err := json.Unmarshal(ack.Body.Bytes(), &receipt); err != nil || len(receipt) != 2 || receipt["id"] != source.ID || receipt["status"] != "pending" {
		t.Fatal("Extension received more than its acknowledgement")
	}
	call("POST", stage, extensionOrigin, grant, "", source, 200)
	if openCalls != 1 {
		t.Fatal("Duplicate delivery opened a second window")
	}
	if strings.Contains(launched, "notes.example") || strings.Contains(launched, "rehearsal") {
		t.Fatal("Launch URL exposed source data")
	}
	call("GET", path, origin, token, "", nil, 404)

	r := httptest.NewRequest("GET", launched, nil)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, r)
	u, err := url.Parse(w.Header().Get("Location"))
	if err != nil || w.Code != 303 || u.RawQuery != "capture="+source.ID {
		t.Fatal("Capture did not open in Cove")
	}
	values, _ := url.ParseQuery(u.Fragment)
	owner := values.Get("cove-session")
	session, err := server.security.Session(owner)
	if err != nil {
		t.Fatal(err)
	}
	proof := session.CSRFToken
	get := func() captureReceipt {
		var out captureReceipt
		response := call("GET", path, origin, owner, "", nil, 200)
		if err := json.Unmarshal(response.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	if got := get(); got.Capture == nil || *got.Capture != source {
		t.Fatal("Review changed the captured source")
	}
	decide := func(status, conversation string) map[string]string {
		return map[string]string{"status": status, "conversation_id": conversation}
	}
	call("POST", path, origin, token, csrf, decide("bound", destination.ID), 404)
	call("POST", path, origin, owner, "", decide("bound", destination.ID), 403)
	call("POST", path, origin, owner, proof, decide("accepted", destination.ID), 409)
	call("POST", path, origin, owner, proof, decide("bound", destination.ID), 200)
	call("POST", path, origin, owner, proof, decide("bound", second.ID), 409)
	if got := get(); got.Conversation != destination.ID || got.Status != "pending" {
		t.Fatal("Review destination was changed")
	}
	if err := store.DeleteConversation(t.Context(), destination.ID); err != nil {
		t.Fatal(err)
	}
	if got := get(); got.Conversation != "" || got.Capture == nil {
		t.Fatal("Deleted destination should return to the picker")
	}
	call("POST", path, origin, owner, proof, decide("bound", second.ID), 200)
	call("POST", path, origin, owner, proof, decide("accepted", second.ID), 200)
	call("POST", path, origin, owner, proof, decide("accepted", second.ID), 200)
	if got := get(); got.Capture != nil || got.Status != "accepted" {
		t.Fatal("Resolved capture still includes source text")
	}
	ack = call("POST", stage, extensionOrigin, grant, "", source, 200)
	if strings.Contains(ack.Body.String(), second.ID) || !strings.Contains(ack.Body.String(), "accepted") || openCalls != 1 {
		t.Fatal("Receipt disclosed a destination or reopened the import")
	}
	altered := source
	altered.Text = "Other content"
	call("POST", stage, extensionOrigin, grant, "", altered, 409)
	now = now.Add(31 * time.Minute)
	// A refreshed test session isolates capture expiry from session idle expiry.
	server.captures.mu.Lock()
	expired := server.captures.find(source.ID) == nil
	server.captures.mu.Unlock()
	if !expired {
		t.Fatal("Receipt survived its retention window")
	}
}

func launchBrowserSessionForCapture(t *testing.T, server *Server, token string) (string, string) {
	t.Helper()
	session, err := server.security.ConsumeLaunchToken(token)
	if err != nil {
		t.Fatal(err)
	}
	return session.ID, session.CSRFToken
}

func TestBrowserCaptureValidation(t *testing.T) {
	valid := browserCapture{1, uuid.NewString(), "mind-map", "Use this passage.", "notes.example", ""}
	for _, change := range []func(*browserCapture){
		func(c *browserCapture) { c.Text = " \t" }, func(c *browserCapture) { c.Text = strings.Repeat("\U0001f4d6", 6001) },
		func(c *browserCapture) { c.URL = "https://other.example/path" }, func(c *browserCapture) { c.URL = "https://notes.example/?ticket=secret" },
		func(c *browserCapture) { c.URL = "https://user@notes.example/path" }, func(c *browserCapture) { c.URL = "https://notes.example/a#b" }, func(c *browserCapture) { c.Domain = "example/embedded" },
		func(c *browserCapture) { c.Intent = "send" }, func(c *browserCapture) { c.Version = 2 },
	} {
		bad := valid
		change(&bad)
		if bad.valid() {
			t.Fatal("Invalid capture passed review")
		}
	}
	valid.Text = strings.Repeat("\U0001f4d6", 6000)
	valid.URL = "https://notes.example:8443/agenda"
	if !valid.valid() {
		t.Fatal("Exact UTF-16 limit or reviewed port rejected")
	}
}

func TestBrowserCaptureRetryAndDismiss(t *testing.T) {
	now := time.Now()
	server := NewServer(Config{Clock: func() time.Time { return now }})
	code, _ := server.extensionAccess.IssueCode()
	token, _ := server.extensionAccess.Redeem(code, func() (string, error) { return uuid.NewString(), nil })
	grant, _ := server.extensionAccess.Authorize(token)
	source := browserCapture{1, uuid.NewString(), "mind-map", "a passage", "notes.example", ""}
	raw, _ := json.Marshal(source)
	call := func() int {
		r := httptest.NewRequest("POST", "http://127.0.0.1:47123/test", strings.NewReader(string(raw)))
		r = r.WithContext(context.WithValue(r.Context(), http.LocalAddrContextKey, &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 47123}))
		w := httptest.NewRecorder()
		server.stageBrowserCapture(w, r, grant)
		return w.Code
	}
	server.captures.open = func(context.Context, string) error { return errors.New("unavailable") }
	if call() != 503 {
		t.Fatal("Should report the launch failure for retry")
	}
	var address string
	server.captures.open = func(_ context.Context, raw string) error { address = raw; return nil }
	if call() != 200 {
		t.Fatal("Retry failed")
	}
	launch, _ := url.Parse(address)
	proof := launch.Query().Get("token")
	session, err := server.security.ConsumeLaunchToken(proof)
	if err != nil || !server.captures.claim(source.ID, proof, session.ID) {
		t.Fatal("Could not recover pending capture")
	}
	const origin = "http://127.0.0.1:47123"
	r := httptest.NewRequest("POST", origin+"/api/browser-captures/"+source.ID, strings.NewReader(`{"status":"dismissed"}`))
	r.Header.Set("Origin", origin)
	r.Header.Set("X-Cove-Session-Token", session.ID)
	r.Header.Set("X-Cove-CSRF-Token", session.CSRFToken)
	w := httptest.NewRecorder()
	server.Handler().ServeHTTP(w, r)
	if w.Code != 200 || strings.Contains(w.Body.String(), source.Text) {
		t.Fatal("Dismissal did not release the source")
	}
	p := server.captures.find(source.ID)
	if p == nil || p.Status != "dismissed" || p.Capture != nil {
		t.Fatal("Dismissed receipt kept the source")
	}
}
