package api

import (
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func (s *Server) extensionSelectionRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST "+extensionPrefix+"selection/memory", s.requireExtension(s.extensionSelectionMemory))
	mux.HandleFunc("POST "+extensionPrefix+"selection/task", s.requireExtension(s.extensionSelectionTask))
}

// The extension can supply only the reviewed text. Scope, existing record IDs,
// source URLs, actions and model choices are outside this request.
func extensionSelectionText(w http.ResponseWriter, r *http.Request) string {
	w.Header().Set("Cache-Control", "no-store")
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var input struct {
		Text string `json:"text"`
	}
	if validStudioInput(r, &input) {
		text := strings.TrimSpace(input.Text)
		if text != "" && !strings.ContainsRune(text, 0) && utf8.RuneCountInString(text) <= 6000 {
			return text
		}
	}
	writeError(w, http.StatusBadRequest, "invalid_selection", "Choose up to 6,000 characters of text.")
	return ""
}

func (s *Server) extensionSelectionMemory(w http.ResponseWriter, r *http.Request, _ localsecurity.ExtensionGrant) {
	text := extensionSelectionText(w, r)
	if text == "" {
		return
	}
	service, ok := s.chat.(*chat.Service)
	if !ok {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "Personal memories are unavailable.")
		return
	}
	_, err := service.SaveMemory(r.Context(), chat.SuggestionScope{}, persistence.Memory{Scope: "global", Text: text})
	switch {
	case errors.Is(err, persistence.ErrInvalidMemory):
		writeError(w, http.StatusBadRequest, "invalid_memory", "Shorten the text to 2,000 characters to save a memory.")
	case errors.Is(err, persistence.ErrMemoryLimit):
		writeError(w, http.StatusConflict, "memory_limit", "Personal memories are full. Manage them in Cove.")
	case err != nil:
		writeError(w, http.StatusInternalServerError, "memory_unavailable", "Could not save this memory.")
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

func (s *Server) extensionSelectionTask(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	if text := extensionSelectionText(w, r); text != "" {
		s.issueExtensionHandoff(w, grant, extensionHandoff{Kind: "task", ConversationID: grant.ConversationID, Text: text})
	}
}
