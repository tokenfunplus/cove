package api

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
)

func desktopStudioText(text string, length int) bool {
	return strings.TrimSpace(text) != "" && !strings.ContainsRune(text, 0) && utf8.RuneCountInString(text) <= length
}

func (s *Server) desktopSpeech(w http.ResponseWriter, r *http.Request, g localsecurity.DesktopGrant) {
	var body struct {
		Model    string `json:"model_id"`
		Text     string `json:"text"`
		Language string `json:"language"`
	}
	valid := desktopUploadJSON(w, r, g, 12<<10, &body)
	if !desktopRequestActive(w, r, g) {
		return
	}
	if !valid || !desktopStudioText(body.Text, 480) || (body.Language != "en" && body.Language != "zh" && body.Language != "ja") {
		writeError(w, 400, "invalid_file", "Choose a language and up to 480 characters.")
		return
	}
	if !s.requireDesktopModel(w, r, g, body.Model, "speech") {
		return
	}
	host, ok := s.chat.(interface {
		SynthesizeDesktopSpeech(context.Context, string, string, string, string) ([]byte, error)
	})
	if !ok {
		writeError(w, 503, "unavailable", "Local speech is unavailable.")
		return
	}
	wav, err := host.SynthesizeDesktopSpeech(r.Context(), g.ID, body.Model, body.Language, body.Text)
	if len(wav) > 12<<20 || len(wav) < 44 {
		err = errors.New("Invalid speech output.")
	}
	s.desktopToolReply(w, r, g, body.Model, "speech", map[string][]byte{"wav_base64": wav}, err)
}

func (s *Server) desktopVision(w http.ResponseWriter, r *http.Request, g localsecurity.DesktopGrant) {
	var body struct {
		Model  string `json:"model_id"`
		Prompt string `json:"prompt"`
		Data   string `json:"png_base64"`
	}
	valid := desktopUploadJSON(w, r, g, desktopFileJSONLimit(documents.MaxFileBytes)+12000, &body)
	if !desktopRequestActive(w, r, g) {
		return
	}
	png, ok := desktopFileBytes(body.Data, documents.MaxFileBytes)
	if !valid || !ok || !desktopStudioText(body.Prompt, 1000) {
		writeError(w, 400, "invalid_file", "Send a PNG and a question.")
		return
	}
	if !s.requireDesktopModel(w, r, g, body.Model, "vision") {
		return
	}
	host, ok := s.chat.(interface {
		RecognizeLocalImage(context.Context, string, string, []byte) (string, error)
	})
	if !ok {
		writeError(w, 503, "unavailable", "Local image understanding is unavailable.")
		return
	}
	text, err := host.RecognizeLocalImage(r.Context(), body.Model, body.Prompt, png)
	s.desktopToolReply(w, r, g, body.Model, "vision", map[string]string{"text": text}, err)
}

func (s *Server) desktopTiming(w http.ResponseWriter, r *http.Request, g localsecurity.DesktopGrant) {
	var f desktopMediaFile
	valid := desktopUploadJSON(w, r, g, desktopFileJSONLimit(localmodels.MaxProcessingAudioBytes), &f)
	if !desktopRequestActive(w, r, g) {
		return
	}
	input, ok := f.input("transcribe")
	if !valid || !ok || f.Language != "" {
		writeError(w, 400, "invalid_file", "Send a supported audio file.")
		return
	}
	if !s.requireDesktopModel(w, r, g, f.Model, "timing") {
		return
	}
	host, ok := s.chat.(interface {
		RunLocalTool(context.Context, string, localmodels.ToolInput) (localmodels.ToolResult, error)
	})
	if !ok {
		writeError(w, 503, "unavailable", "Local word timing is unavailable.")
		return
	}
	result, err := host.RunLocalTool(r.Context(), "local.segments", localmodels.ToolInput{File: input, Transcriber: f.Model})
	s.desktopToolReply(w, r, g, f.Model, "timing", map[string][]localmodels.Interval{"words": append([]localmodels.Interval{}, result.Segments...)}, err)
}
