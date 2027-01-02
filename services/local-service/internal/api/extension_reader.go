package api

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

func (s *Server) extensionReader(w http.ResponseWriter, r *http.Request, _ localsecurity.ExtensionGrant) {
	var input struct {
		Data []byte `json:"data"`
		Page int    `json:"page"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 6<<20)
	if decodeJSON(r, &input) != nil {
		writeError(w, 400, "invalid_media", "Choose a PNG or PDF up to 4 MiB.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	result, err := documents.ReadPage(ctx, input.Data, input.Page)
	if err != nil {
		writeError(w, 422, "reader_unavailable", "Could not read the image or page. Check the file and the installed Cove reader.")
		return
	}
	writeJSON(w, 200, result)
}

func (s *Server) extensionTranscribers() []string {
	service := s.features.ModelCatalog
	if service == nil {
		return nil
	}
	statuses, _ := service.LocalModels()
	var models []string
	for _, status := range statuses {
		if entry, err := localmodels.Lookup(status.ID); err == nil && entry.Role == "transcription" && status.State == "installed" && status.RuntimeReady {
			models = append(models, status.ID)
		}
	}
	return models
}

func (s *Server) extensionSpeech(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	service := s.features.Reader
	var input struct {
		Text string `json:"text"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32<<10)
	if service == nil || decodeJSON(r, &input) != nil {
		writeError(w, 400, "invalid_speech", "Choose text for reading.")
		return
	}
	audio, err := service.ReadBrowserText(r.Context(), grant.ConversationID, input.Text)
	if err != nil {
		writeError(w, 422, "speech_unavailable", "Check your voice in Cove or choose a shorter passage.")
		return
	}
	writeJSON(w, 200, map[string]any{"wav": audio})
}

func (s *Server) extensionSpeechOptions(w http.ResponseWriter, r *http.Request, _ localsecurity.ExtensionGrant) {
	w.Header().Set("Cache-Control", "no-store")
	service := s.features.Reader
	if service != nil {
		options, err := service.BrowserSpeechOptions(r.Context())
		if err == nil {
			writeJSON(w, http.StatusOK, options)
			return
		}
	}
	writeError(w, http.StatusServiceUnavailable, "speech_unavailable", "Check Speech settings in Cove.")
}

func (s *Server) extensionCloudSpeech(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	w.Header().Set("Cache-Control", "no-store")
	service := s.features.Reader
	var input struct {
		Text string `json:"text"`
		speech.BrowserChoice
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32<<10)
	if service == nil || !validJSONBody(r, &input) || !input.Confirmed || input.Provider == "" || input.Model == "" || input.Revision == "" || input.Speed <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_speech", "Choose a voice and confirm this reading in Ask Cove.")
		return
	}
	audio, rate, err := service.ReadBrowserCloud(r.Context(), grant.ConversationID, input.Text, input.BrowserChoice)
	switch {
	case errors.Is(err, speech.ErrBrowserSpeechChanged):
		writeError(w, http.StatusConflict, "speech_changed", speech.ErrBrowserSpeechChanged.Error())
	case err != nil:
		writeError(w, http.StatusUnprocessableEntity, "speech_unavailable", "Check your speech provider in Cove or choose a shorter passage.")
	default:
		writeJSON(w, http.StatusOK, map[string]any{"wav": audio, "playbackRate": rate})
	}
}

func (s *Server) extensionToolText(w http.ResponseWriter, r *http.Request, _ localsecurity.ExtensionGrant) {
	var input struct {
		Body  string `json:"body"`
		Model string `json:"model_id"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 96<<10)
	if decodeJSON(r, &input) != nil || strings.TrimSpace(input.Body) == "" || utf8.RuneCountInString(input.Body) > extensionMaxPrompt {
		writeError(w, 400, "invalid_prompt", "Enter a prompt of up to 12,000 characters.")
		return
	}
	if input.Model == "" {
		target, _, err := s.extensionModel(r.Context())
		if err == nil {
			input.Model = target.ModelID
		}
	}
	service := s.features.BrowserTools
	if service == nil || !localmodels.IsChatModel(input.Model) {
		writeError(w, http.StatusConflict, "local_model_required", "Choose an installed Cove chat model.")
		return
	}
	text, err := service.BrowserTool(r.Context(), input.Model, input.Body)
	if err != nil {
		writeGenerationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": text})
}
