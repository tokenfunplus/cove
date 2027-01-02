package api

import (
	"context"
	"encoding/base64"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
)

type studioChat struct{ desktopTestChat }

var desktopVoiceFixture = append([]byte("RIFF\x26\x00\x00\x00WAVE"), make([]byte, 34)...)

func (*studioChat) LocalModels() ([]localmodels.Status, error) {
	vision, err := localmodels.Lookup(localmodels.SmolVLMID)
	return []localmodels.Status{{Model: vision, State: "installed", RuntimeReady: true}, {Model: localmodels.Model{ID: "voice", Name: "Voice", Role: "tts"}, State: "installed", RuntimeReady: true}}, err
}
func (*studioChat) WordTimingLocales(context.Context) []string { return []string{"en_US"} }
func (*studioChat) SynthesizeDesktopSpeech(_ context.Context, grant, model, language, text string) ([]byte, error) {
	if grant != "example" || model != "voice" || language != "en" || text != "hello" {
		return nil, context.Canceled
	}
	return desktopVoiceFixture, nil
}
func (*studioChat) RecognizeLocalImage(_ context.Context, model, prompt string, png []byte) (string, error) {
	if model != localmodels.SmolVLMID || prompt != "Describe" || string(png) != "abc" {
		return "", context.Canceled
	}
	return "Scene", nil
}
func (*studioChat) RunLocalTool(ctx context.Context, method string, input localmodels.ToolInput) (localmodels.ToolResult, error) {
	if method != "local.segments" || input.Transcriber != "word-timing-en_US" || input.File.Name != "input.wav" {
		return localmodels.ToolResult{}, context.Canceled
	}
	return localmodels.ToolResult{Segments: []localmodels.Interval{{Start: 0, End: 1, Text: "Hey"}}}, nil
}

func TestDesktopStudio(t *testing.T) {
	service := &studioChat{}
	s := NewServer(Config{Chat: service, Features: &Features{ModelCatalog: service, Timing: service, DesktopSpeech: service, Vision: service, Tools: service}})
	check := func(handler desktopHandlerFunc, body string, want int, fragment string) {
		t.Helper()
		req := httptest.NewRequestWithContext(t.Context(), "POST", "/", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		handler(w, req, localsecurity.DesktopGrant{Context: t.Context(), ID: "example"})
		if w.Code != want || !strings.Contains(w.Body.String(), fragment) {
			t.Fatalf("Unexpected studio response %d", w.Code)
		}
	}
	check(s.desktopSpeech, `{"model_id":"voice","text":"hello","language":"en"}`, 200,
		`"wav_base64":"`+base64.StdEncoding.EncodeToString(desktopVoiceFixture)+`"`)
	check(s.desktopSpeech, `{"model_id":"voice","text":"","language":"en"}`, 400, "invalid_file")
	check(s.desktopSpeech, `{"model_id":"remote","text":"hello","language":"en"}`, 422, "model_unavailable")
	check(s.desktopVision, `{"model_id":"`+localmodels.SmolVLMID+`","prompt":"Describe","png_base64":"YWJj"}`, 200, "Scene")
	check(s.desktopVision, `{"model_id":"voice","prompt":"Describe","png_base64":"YWJj"}`, 422, "model_unavailable")
	check(s.desktopTiming, `{"model_id":"word-timing-en_US","name":"audio.wav","data_base64":"YWJj"}`, 200, "Hey")
	check(s.desktopTiming, `{"model_id":"word-timing-ja_JP","name":"audio.wav","data_base64":"YWJj"}`, 422, "model_unavailable")
}
