package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

type launcherModelTaskFixture struct {
	chat.Chat
	models  []localmodels.Status
	stopped string
	audio   documents.Input
	voiceID string
}

func (fixture *launcherModelTaskFixture) HasActiveGenerationBatch() bool { return true }

func (fixture *launcherModelTaskFixture) LocalModels() ([]localmodels.Status, error) {
	return fixture.models, nil
}

func (fixture *launcherModelTaskFixture) CancelLocalModel(_ context.Context, id string) error {
	fixture.stopped = id
	return nil
}

func (fixture *launcherModelTaskFixture) ProcessLocalFile(_ context.Context, id string, input documents.Input, _ string) (localmodels.Processed, error) {
	fixture.audio = input
	fixture.voiceID = id
	return localmodels.Processed{Text: "Synthetic voice note."}, nil
}

func TestLauncherModelTasksAndVoiceNotesUseControlToken(t *testing.T) {
	fixture := &launcherModelTaskFixture{models: []localmodels.Status{
		{Model: localmodels.Model{ID: "downloading-fixture", Name: "Synthetic model", Bytes: 100, URL: "https://example.test/model"}, State: "downloading", Downloaded: 40},
		{Model: localmodels.Model{ID: "voice-unavailable", Role: "transcription"}, State: "installed"},
		{Model: localmodels.Model{ID: localmodels.WhisperSmallID, Name: "Synthetic transcription", Role: "transcription"}, State: "installed", RuntimeReady: true},
	}}
	server := NewServer(Config{Chat: fixture, Features: &Features{Downloads: fixture, Files: fixture}, ControlToken: "fixture-control"})
	post := func(path, controlToken, body, contentType string) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:47123"+path, strings.NewReader(body))
		request.Header.Set("X-Cove-Control-Token", controlToken)
		request.Header.Set("Content-Type", contentType)
		response := httptest.NewRecorder()
		server.Handler().ServeHTTP(response, request)
		return response
	}
	const tasks = "/internal/control/desktop-model-tasks"
	const cancel = tasks + "/downloading-fixture/cancel"
	const voice = "/internal/control/voice-note/" + localmodels.WhisperSmallID
	for _, path := range []string{tasks, cancel, voice} {
		if response := post(path, "", "synthetic audio", "audio/mp4"); response.Code != http.StatusUnauthorized {
			t.Fatalf("unauthenticated %s status = %d", path, response.Code)
		}
	}
	list := post(tasks, "fixture-control", "", "")
	if list.Code != http.StatusOK || list.Header().Get("Cache-Control") != "no-store" || strings.Contains(list.Body.String(), "source_url") {
		t.Fatalf("launcher model list: status %d, body %s", list.Code, list.Body)
	}
	var status struct {
		Working   bool               `json:"working"`
		Downloads []launcherDownload `json:"downloads"`
		VoiceNote launcherModel      `json:"voice_note_model"`
	}
	if err := json.Unmarshal(list.Body.Bytes(), &status); err != nil {
		t.Fatal(err)
	}
	if !status.Working || len(status.Downloads) != 1 || status.Downloads[0].Downloaded != 40 || status.Downloads[0].ID != "downloading-fixture" || status.VoiceNote.ID != localmodels.WhisperSmallID {
		t.Fatalf("unexpected model tasks: %+v", status)
	}
	if response := post(cancel, "fixture-control", "", ""); response.Code != http.StatusNoContent || fixture.stopped != "downloading-fixture" {
		t.Fatalf("cancel status = %d, stopped = %q", response.Code, fixture.stopped)
	}
	invalid := post("/internal/control/voice-note/"+localmodels.ChatID, "fixture-control", "synthetic audio", "audio/mp4")
	if invalid.Code != http.StatusBadRequest || fixture.voiceID != "" {
		t.Fatal("non-transcription model was accepted")
	}
	unsupported := post(voice, "fixture-control", "synthetic audio", "text/plain")
	if unsupported.Code != http.StatusUnsupportedMediaType || fixture.voiceID != "" {
		t.Fatal("unsupported voice-note format was accepted")
	}
	transcript := post(voice, "fixture-control", "synthetic audio", "audio/mp4")
	if transcript.Code != http.StatusOK || fixture.voiceID != localmodels.WhisperSmallID || fixture.audio.Name != "Voice Note.m4a" || string(fixture.audio.Data) != "synthetic audio" {
		t.Fatalf("voice note: status %d, worker input %+v", transcript.Code, fixture.audio)
	}
	if strings.Contains(transcript.Body.String(), "synthetic audio") || !strings.Contains(transcript.Body.String(), "Synthetic voice note.") {
		t.Fatalf("expected transcript only, got %s", transcript.Body)
	}
}
