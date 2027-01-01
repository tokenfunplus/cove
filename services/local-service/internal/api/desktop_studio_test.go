package api

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
)

type studioChat struct{ desktopTestChat }

func (*studioChat) LocalModels() ([]localmodels.Status, error) {
	vision, err := localmodels.Lookup(localmodels.SmolVLMID)
	return []localmodels.Status{{Model: vision, State: "installed", RuntimeReady: true}, {Model: localmodels.Model{ID: "voice", Name: "Voice", Role: "tts"}, State: "installed", RuntimeReady: true}}, err
}
func (*studioChat) WordTimingLocales(context.Context) []string { return []string{"en_US"} }
func (*studioChat) SynthesizeDesktopSpeech(context.Context, string, string, string, string) ([]byte, error) {
	return make([]byte, 44), nil
}
func (*studioChat) RecognizeLocalImage(context.Context, string, string, []byte) (string, error) {
	return "Scene", nil
}
func (*studioChat) RunLocalTool(ctx context.Context, method string, input localmodels.ToolInput) (localmodels.ToolResult, error) {
	if method != "local.segments" || input.Transcriber != "word-timing-en_US" || input.File.Name != "input.wav" {
		return localmodels.ToolResult{}, context.Canceled
	}
	return localmodels.ToolResult{Segments: []localmodels.Interval{{Start: 0, End: 1, Text: "Hey"}}}, nil
}

func TestDesktopStudio(t *testing.T) {
	s := NewServer(Config{Chat: &studioChat{}})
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
	check(s.desktopSpeech, `{"model_id":"voice","text":"hello","language":"en"}`, 200, "wav_base64")
	check(s.desktopSpeech, `{"model_id":"voice","text":"","language":"en"}`, 400, "invalid_file")
	check(s.desktopSpeech, `{"model_id":"remote","text":"hello","language":"en"}`, 422, "model_unavailable")
	check(s.desktopVision, `{"model_id":"`+localmodels.SmolVLMID+`","prompt":"Describe","png_base64":"YWJj"}`, 200, "Scene")
	check(s.desktopVision, `{"model_id":"voice","prompt":"Describe","png_base64":"YWJj"}`, 422, "model_unavailable")
	check(s.desktopTiming, `{"model_id":"word-timing-en_US","name":"audio.wav","data_base64":"YWJj"}`, 200, "Hey")
	check(s.desktopTiming, `{"model_id":"word-timing-ja_JP","name":"audio.wav","data_base64":"YWJj"}`, 422, "model_unavailable")
}
