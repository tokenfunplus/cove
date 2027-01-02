package api

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

type speechAPIChat struct {
	chat.Chat
	owner       string
	calls       int
	debateInput chat.DebateSpeechInput
}

func (s *speechAPIChat) SpeechSettings(context.Context) (chat.SpeechConfiguration, error) {
	return chat.SpeechConfiguration{Settings: speech.DefaultSettings(), Models: []chat.SpeechModel{}}, nil
}
func (s *speechAPIChat) SaveSpeechSettings(ctx context.Context, v persistence.SpeechSettings) (chat.SpeechConfiguration, error) {
	s.calls++
	return s.SpeechSettings(ctx)
}
func (s *speechAPIChat) ReadAloud(ctx context.Context, owner string, input chat.SpeechInput) (speech.JobStatus, error) {
	return speech.JobStatus{}, &speech.ModelRequiredError{Language: "en"}
}
func (s *speechAPIChat) ReadDebateAloud(ctx context.Context, owner string, input chat.DebateSpeechInput) (speech.JobStatus, error) {
	s.calls++
	s.owner = owner
	s.debateInput = input
	return speech.JobStatus{ID: "debate-reading", State: "preparing"}, nil
}
func (s *speechAPIChat) PreviewSpeech(ctx context.Context, owner string, input chat.SpeechPreview) (speech.JobStatus, error) {
	s.calls++
	s.owner = owner
	return speech.JobStatus{ID: "job", State: "completed"}, nil
}
func (s *speechAPIChat) SpeechStatus(owner, id string) (speech.JobStatus, error) {
	return speech.JobStatus{ID: id, State: "completed"}, nil
}
func (s *speechAPIChat) SpeechAudio(owner, id string, index int) ([]byte, error) {
	if owner != s.owner {
		return nil, speech.ErrNotFound
	}
	return []byte("RIFFfixture"), nil
}
func (s *speechAPIChat) StopSpeech(ctx context.Context, owner, id string) error {
	if owner != s.owner {
		return speech.ErrNotFound
	}
	return nil
}

func speechRequests(server *Server) func(method, path, body, session, nonce string) *httptest.ResponseRecorder {
	handler := server.Handler()
	return func(method, path, body, session, nonce string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "http://127.0.0.1:47123"+path, strings.NewReader(body))
		r.Host = "127.0.0.1:47123"
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", "http://127.0.0.1:47123")
		r.Header.Set("X-Cove-Session-Token", session)
		r.Header.Set("X-Cove-CSRF-Token", nonce)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
}

func TestSpeechAPIEnforcesSessionCSRFAndAudioOwnership(t *testing.T) {
	service := &speechAPIChat{}
	server := NewServer(Config{LaunchToken: "launch-token", Chat: service, Features: &Features{Speech: service}})
	token, csrf := launchBrowserSession(t, server)
	call := speechRequests(server)
	if got := call("GET", "/api/speech/settings", "", "", ""); got.Code != 401 {
		t.Fatal("anonymous speech configuration allowed", got.Code)
	}
	if got := call("POST", "/api/speech/preview", `{"text":"Read locally"}`, token, ""); got.Code != 403 || service.calls != 0 {
		t.Fatal("CSRF-free synthesis allowed", got.Code)
	}
	if got := call("POST", "/api/speech/preview", `{"text":"Read locally"}`, token, csrf); got.Code != 200 {
		t.Fatal(got.Code, got.Body.String())
	}
	if got := call("GET", "/api/speech/job/chunks/0", "", token, ""); got.Code != 200 || got.Header().Get("Cache-Control") != "no-store" || got.Header().Get("Content-Type") != "audio/wav" {
		t.Fatal("invalid audio response", got.Code)
	}
	if got := call("GET", "/api/speech/job/audio", "", token, ""); got.Header().Get("Content-Disposition") == "" {
		t.Fatal("audio export missing filename")
	}
	server.security.RegisterLaunchToken("launch-token")
	other, _ := launchBrowserSession(t, server)
	if got := call("GET", "/api/speech/job/audio", "", other, ""); got.Code != 404 {
		t.Fatal("audio crossed browser sessions", got.Code)
	}
	if got := call("POST", "/api/speech", `{"conversation_id":"chat","message_id":"answer"}`, token, csrf); got.Code != 409 || !strings.Contains(got.Body.String(), "speech_model_required") {
		t.Fatal("missing-model guidance not returned", got.Code)
	}
	for _, selection := range []string{strings.Repeat("\u4e2d", 5500), strings.Repeat(`\ud83d\ude00`, 6000)} {
		body := `{"conversation_id":"chat","message_id":"answer","selection":"` + selection + `"}`
		if got := call("POST", "/api/speech", body, token, csrf); got.Code != 409 {
			t.Fatal("valid multibyte/escaped selection did not reach Chat", got.Code)
		}
	}
	if got := call("POST", "/api/speech/preview", `{"text":"Read","unexpected":true}`, token, csrf); got.Code != 400 {
		t.Fatal("invalid preview accepted", got.Code)
	}
	before := service.calls
	if got := call("POST", "/api/speech/debate", `{"debate_id":"debate","turn_id":"turn"}`, token, ""); got.Code != 403 || service.calls != before {
		t.Fatal("CSRF-free debate reading allowed", got.Code)
	}
	if got := call("POST", "/api/speech/debate", `{"debate_id":"debate","turn_id":"turn","text":"untrusted"}`, token, csrf); got.Code != 400 || service.calls != before {
		t.Fatal("caller-supplied debate text accepted", got.Code)
	}
	if got := call("POST", "/api/speech/debate", `{"debate_id":"debate","turn_id":"turn","provider":"fish-audio"}`, token, csrf); got.Code != 200 || service.owner == "" || service.debateInput != (chat.DebateSpeechInput{DebateID: "debate", TurnID: "turn", Provider: "fish-audio"}) {
		t.Fatal("debate reading lost source or session", got.Code)
	}
	if got := call("GET", "/api/speech/job/chunks/2047", "", token, ""); got.Code != 200 {
		t.Fatal("valid streaming chunk rejected", got.Code)
	}
	if got := call("GET", "/api/speech/job/chunks/2048", "", token, ""); got.Code != 404 {
		t.Fatal("invalid chunk accepted", got.Code)
	}
	if got := call("GET", "/api/speech/job/audio?format=m4a", "", other, ""); got.Code != 404 {
		t.Fatal("conversion skipped audio ownership", got.Code)
	}
	if got := call("GET", "/api/speech/job/audio?format=unknown", "", token, ""); got.Code != 400 {
		t.Fatal("invalid format accepted", got.Code)
	}
}

// Keep settings, key deletion and session enforcement real. Never contact a provider.
type speechProviderChat struct {
	*chat.Service
	provider, key string
	save          bool
	remember      bool
	calls         int
}

func (s *speechProviderChat) ConnectSpeech(_ context.Context, provider, key string, save bool) ([]speech.Voice, error) {
	s.provider, s.key, s.save = provider, key, save
	s.calls++
	return []speech.Voice{{ID: "voice", Name: "Fixture"}}, nil
}

func (s *speechProviderChat) ReadAloud(_ context.Context, _ string, in chat.SpeechInput) (speech.JobStatus, error) {
	s.remember = in.RememberProvider
	if in.Provider == "" {
		return speech.JobStatus{}, speech.ErrCloudConfirmation
	}
	return speech.JobStatus{Provider: in.Provider}, nil
}

func TestSpeechProviderAPIProtectsSettingsAndKeys(t *testing.T) {
	root := t.TempDir()
	store, err := persistence.OpenSQLite(filepath.Join(root, "speech.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	manager := speech.New(root, "", store)
	defer manager.Close()
	secrets := credentials.NewMemoryStore()
	if err := secrets.ReplaceAfterValidation(t.Context(), "cove-speech/elevenlabs", 0, credentials.Secret{Value: "stored-fixture"}); err != nil {
		t.Fatal(err)
	}
	manager.SetCloudCredentials(secrets)
	service := &speechProviderChat{Service: chat.NewService(store, nil, nil)}
	service.SetSpeech(manager)
	server := NewServer(Config{LaunchToken: "launch-token", Chat: service, Features: &Features{Speech: service, SpeechProviders: service}})
	token, csrf := launchBrowserSession(t, server)
	call := speechRequests(server)
	const (
		key       = "/api/speech/providers/elevenlabs/key"
		voices    = "/api/speech/providers/elevenlabs/voices"
		settings  = "/api/speech/settings"
		candidate = `{"api_key":"candidate-fixture"}`
	)
	for _, route := range []struct{ method, path string }{
		{"POST", "/api/speech/providers/elevenlabs/diagnostics"},
		{"PUT", key}, {"DELETE", key}, {"POST", voices}, {"PUT", settings},
	} {
		if got := call(route.method, route.path, candidate, "", ""); got.Code != 401 {
			t.Fatalf("anonymous %s %s returned %d", route.method, route.path, got.Code)
		}
		if got := call(route.method, route.path, candidate, token, ""); got.Code != 403 {
			t.Fatalf("missing CSRF token for %s %s returned %d", route.method, route.path, got.Code)
		}
	}
	for _, body := range []string{candidate + "{}", `{"api_key":"candidate-fixture","url":"https://invalid.example"}`, `{"api_key":"` + strings.Repeat("x", 8192) + `"}`} {
		if got := call("PUT", key, body, token, csrf); got.Code != 400 || strings.Contains(got.Body.String(), "candidate-fixture") {
			t.Fatal("invalid key request accepted or disclosed", got.Code)
		}
	}
	if service.calls != 0 {
		t.Fatal("invalid requests reached provider validation")
	}
	for i, tc := range []struct {
		method, path, body, wantKey string
		save                        bool
	}{
		{"POST", voices, candidate, "candidate-fixture", false},
		{"POST", voices, `{}`, "", false},
		{"PUT", key, candidate, "candidate-fixture", true},
	} {
		got := call(tc.method, tc.path, tc.body, token, csrf)
		if got.Code != 200 || got.Header().Get("Cache-Control") != "no-store" || strings.Contains(got.Body.String(), "candidate-fixture") || !strings.Contains(got.Body.String(), `"id":"voice"`) {
			t.Fatal("voice response missing, cacheable or disclosed the test key", got.Code)
		}
		if service.calls != i+1 || service.provider != "elevenlabs" || service.key != tc.wantKey || service.save != tc.save {
			t.Fatal("voice refresh, test and save routed incorrectly")
		}
	}
	const prefs = `{"mode":"auto","volume":0.8,"threads":2,"provider":"elevenlabs","cloud_profiles":{"elevenlabs":{"model_id":"eleven_flash_v2_5","voice_id":"voice","speed":1,"skip_answer_confirmation":true}}}`
	withKey := strings.Replace(prefs, `"voice_id"`, `"api_key":"candidate-fixture","voice_id"`, 1)
	if got := call("PUT", settings, withKey, token, csrf); got.Code != 400 || strings.Contains(got.Body.String(), "candidate-fixture") {
		t.Fatal("settings accepted or disclosed credentials")
	}
	if got := call("PUT", settings, prefs, token, csrf); got.Code != 200 || got.Header().Get("Cache-Control") != "no-store" || strings.Contains(got.Body.String(), "stored-fixture") {
		t.Fatal("cloud preferences unavailable, cacheable or disclosed the stored key", got.Code)
	}
	checkSettings := func(configured bool) {
		t.Helper()
		got := call("GET", settings, "", token, "")
		if got.Code != 200 || got.Header().Get("Cache-Control") != "no-store" || strings.Contains(got.Body.String(), "stored-fixture") {
			t.Fatal("settings unavailable, cacheable or disclosed the stored key", got.Code)
		}
		var config chat.SpeechConfiguration
		if err := json.Unmarshal(got.Body.Bytes(), &config); err != nil {
			t.Fatal(err)
		}
		profile := config.Settings.CloudProfiles["elevenlabs"]
		if configured && (config.Settings.Provider != "elevenlabs" || profile.VoiceID != "voice" || !profile.SkipAnswerConfirmation) {
			t.Fatal("saved provider, voice or approval was lost")
		}
		for _, provider := range config.Providers {
			if provider.ID == "elevenlabs" && provider.Configured == configured {
				return
			}
		}
		t.Fatal("incorrect provider connection status")
	}
	checkSettings(true)
	if got := call("DELETE", key, "", token, csrf); got.Code != 204 || got.Body.Len() != 0 || got.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("incorrect key deletion response", got.Code)
	}
	checkSettings(false)
	if got := call("POST", "/api/speech", `{"conversation_id":"chat","message_id":"answer"}`, token, csrf); got.Code != 409 || responseErrorCode(t, got) != "speech_confirmation_required" {
		t.Fatal("missing cloud confirmation was not reported", got.Code)
	}
	if got := call("POST", "/api/speech", `{"conversation_id":"chat","message_id":"answer","provider":"anytospeech","remember_provider":true}`, token, csrf); got.Code != 200 || !strings.Contains(got.Body.String(), `"provider":"anytospeech"`) || !service.remember {
		t.Fatal("confirmed provider or remember choice lost", got.Code)
	}
}

func TestElevenLabsTuningRequiresAllFields(t *testing.T) {
	service := &speechAPIChat{}
	server := NewServer(Config{LaunchToken: "launch-token", Chat: service, Features: &Features{Speech: service}})
	token, csrf := launchBrowserSession(t, server)
	call := speechRequests(server)
	const valid = `{"stability":0,"similarity_boost":0,"style":0,"use_speaker_boost":false}`
	for _, tuning := range []string{
		valid,
		`{}`,
		`{"stability":0,"similarity_boost":0,"style":0}`,
		`{"stability":null,"similarity_boost":0,"style":0,"use_speaker_boost":false}`,
		`{"stability":0,"similarity_boost":0,"style":0,"use_speaker_boost":false,"extra":1}`,
	} {
		want := 400
		if tuning == valid {
			want = 200
		}
		profile := `{"model_id":"eleven_flash_v2_5","voice_id":"base","speed":1,"elevenlabs":` + tuning + `}`
		settings := `{"cloud_profiles":{"elevenlabs":` + profile + `}}`
		preview := `{"provider":"elevenlabs","text":"Sample","cloud_profile":` + profile + `}`
		if got := call("PUT", "/api/speech/settings", settings, token, csrf); got.Code != want {
			t.Errorf("settings with %s returned %d, want %d", tuning, got.Code, want)
		}
		if got := call("POST", "/api/speech/preview", preview, token, csrf); got.Code != want {
			t.Errorf("preview with %s returned %d, want %d", tuning, got.Code, want)
		}
	}
	if service.calls != 2 {
		t.Error("invalid tuning reached the speech service")
	}
}
