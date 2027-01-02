package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

type cameraSpeechChat struct {
	fakeChat
	requests []speech.Request
	finish   func()
}

func (s *cameraSpeechChat) StartBrowserAppSpeech(_ context.Context, _, _ string, request speech.Request) (speech.JobStatus, error) {
	s.requests = append(s.requests, request)
	return speech.JobStatus{ID: "cue"}, nil
}

func (s *cameraSpeechChat) FinishBrowserAppSpeech(_ context.Context, _, _, _ string) ([]byte, error) {
	if s.finish != nil {
		s.finish()
	}
	return []byte("RIFFfixture"), nil
}

func TestCameraSpeechUsesRegisteredModelsAndBothGrants(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	rt := appruntime.New(store, nil, nil, nil)
	grants := []string{"speech.speak", "camera.capture"}
	manifest, _ := json.Marshal(appruntime.Manifest{
		Format: appruntime.Format, Publisher: "test", App: "booth", Name: "Booth",
		Version: "1.0.0", Entry: "index.html", Capabilities: grants,
	})
	pkg, err := appruntime.FromFiles(map[string][]byte{"manifest.json": manifest, "index.html": []byte("<title>Booth</title>")})
	if err != nil {
		t.Fatal(err)
	}
	preview, err := rt.Preview("owner", pkg)
	if err != nil {
		t.Fatal(err)
	}
	app, err := rt.Install(t.Context(), "owner", preview.ID, "", "Booth", grants[:1], nil)
	if err != nil {
		t.Fatal(err)
	}
	chat := &cameraSpeechChat{}
	server := NewServer(Config{BrowserApps: rt, Chat: chat, Features: &Features{BrowserSpeech: chat}, LaunchToken: "launch-token"})
	token, csrf := launchBrowserSession(t, server)
	call := func(fields map[string]any) *httptest.ResponseRecorder {
		t.Helper()
		in := map[string]any{"generation": app.Generation, "revision": app.Revision,
			"cameraModelId": "kokoro-en", "language": "en", "rate": 1, "text": "Smile"}
		for k, v := range fields {
			in[k] = v
		}
		body, _ := json.Marshal(in)
		const origin = "http://127.0.0.1:47123"
		r := httptest.NewRequest(http.MethodPost, origin+"/api/browser-apps/instances/"+app.ID+"/speech", bytes.NewReader(body))
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Cove-Session-Token", token)
		r.Header.Set("X-Cove-CSRF-Token", csrf)
		w := httptest.NewRecorder()
		server.Handler().ServeHTTP(w, r)
		return w
	}
	configure := func(permissions []string) {
		t.Helper()
		roles := []persistence.BrowserModelRole{{ID: "guide", SpeechModelID: "kokoro-en", VoiceID: "af_heart"}}
		app, err = rt.Configure(app.ID, app.Revision, app.Name, true, permissions, false, "", "", roles)
		if err != nil {
			t.Fatal(err)
		}
	}
	if w := call(nil); w.Code != 400 || len(chat.requests) != 0 {
		t.Fatalf("missing camera grant: %d", w.Code)
	}
	if w := call(map[string]any{"cameraModelId": ""}); w.Code != 200 || chat.requests[0].ModelID != "" {
		t.Fatalf("ordinary speech changed: %d", w.Code)
	}
	configure(grants[1:])
	if w := call(nil); w.Code != 400 {
		t.Fatalf("missing speech grant: %d", w.Code)
	}
	configure(grants)
	for _, fields := range []map[string]any{
		{"cameraModelId": "/tmp/model"}, {"language": "zh"}, {"text": strings.Repeat("x", 65)},
		{"role": "guide", "cameraModelId": "kitten-nano-en"}, {"calm": true}, {"autoplay": true},
		{"revision": 0},
	} {
		if w := call(fields); w.Code != 400 {
			t.Fatalf("invalid camera option accepted: %v", fields)
		}
	}
	if len(chat.requests) != 1 {
		t.Fatal("unapproved speech reached synthesis")
	}
	if w := call(nil); w.Code != 200 || chat.requests[1].ModelID != "kokoro-en" || chat.requests[1].VoiceID != "" {
		t.Fatalf("model selection: %d", w.Code)
	}
	if w := call(map[string]any{"role": "guide"}); w.Code != 200 || chat.requests[2].VoiceID != "af_heart" {
		t.Fatalf("configured role: %d", w.Code)
	}
	chat.finish = func() { configure(grants[:1]) }
	if w := call(nil); w.Code != 400 || strings.Contains(w.Body.String(), "RIFFfixture") {
		t.Fatalf("delivered speech after revocation: %d", w.Code)
	}
}
