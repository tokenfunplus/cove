package api

import (
	"errors"
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func (s *Server) chatLibrary(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	library := s.library
	if library == nil {
		writeError(w, 503, "unavailable", "Library unavailable.")
		return
	}
	var result any
	var err error
	id := r.PathValue("item")
	switch r.Method {
	case http.MethodPost:
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		var item persistence.LibraryItem
		if !validJSONBody(r, &item) {
			err = persistence.ErrLibraryInput
		} else {
			result, err = library.SaveLibraryItem(r.Context(), item)
		}
	case http.MethodDelete:
		r.Body = http.MaxBytesReader(w, r.Body, 1024)
		var input struct {
			Revision int64 `json:"revision"`
		}
		if !validJSONBody(r, &input) {
			err = persistence.ErrLibraryInput
		} else {
			err = library.DeleteLibraryItem(r.Context(), id, input.Revision)
		}
		result = map[string]bool{"deleted": err == nil}
	default:
		if id != "" {
			result, err = library.CanvasVersions(r.Context(), id)
		} else {
			result, err = library.Library(r.Context(), r.URL.Query().Get("project_id"), r.URL.Query().Get("kind"))
		}
	}
	switch {
	case errors.Is(err, persistence.ErrLibraryConflict):
		writeError(w, 409, "library_changed", "This item or its project changed. Reopen the library to review the latest version.")
	case errors.Is(err, persistence.ErrLibraryInput):
		writeError(w, 400, "invalid_library_item", "Check the title and length of the item.")
	case err != nil:
		writeError(w, 500, "library_unavailable", "Could not access the library.")
	default:
		writeJSON(w, 200, result)
	}
}

func (s *Server) temporaryChat(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	service := s.features.Temporary
	if service == nil {
		writeError(w, 503, "unavailable", "Temporary chat unavailable.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	var input struct {
		Model string   `json:"model"`
		Turns []string `json:"turns"`
	}
	if !validJSONBody(r, &input) {
		writeError(w, 400, "invalid_input", "Check the message length.")
		return
	}
	answer, err := service.TemporaryChat(r.Context(), input.Model, input.Turns)
	if errors.Is(err, chat.ErrInvalidTemporaryChat) {
		writeError(w, 400, "invalid_input", "Start a new temporary chat. This transcript is full.")
		return
	}
	if err != nil {
		writeError(w, 409, "temporary_chat_unavailable", "Check that the local model is ready and no other generation is running.")
		return
	}
	writeJSON(w, 200, map[string]string{"answer": answer})
}
