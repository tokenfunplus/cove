package api

import (
	"context"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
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
	service, ok := s.chat.(interface {
		LocalModels() ([]localmodels.Status, error)
	})
	if !ok {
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
	service, ok := s.chat.(interface {
		ReadBrowserText(context.Context, string, string) ([]byte, error)
	})
	var input struct {
		Text string `json:"text"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32<<10)
	if !ok || decodeJSON(r, &input) != nil {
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
	service, ok := s.chat.(interface {
		BrowserTool(context.Context, string, string) (string, error)
	})
	if !ok || !localmodels.IsChatModel(input.Model) {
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
