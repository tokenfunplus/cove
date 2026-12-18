package api

import (
	"errors"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"net/http"
)

func (s *Server) visualRecords(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	service, ok := s.chat.(persistence.VisualStore)
	if !ok {
		writeError(w, 503, "unavailable", "Visual library unavailable.")
		return
	}
	id := r.PathValue("id")
	app := id == ""
	if app {
		id = r.PathValue("item")
	}
	var result any
	var err error
	switch r.Method {
	case http.MethodGet:
		if app && id == "" {
			result, err = service.ListVisualApps(r.Context())
		} else {
			result, err = service.VisualRecord(r.Context(), id, app)
		}
	case http.MethodPost:
		var in persistence.VisualInput
		r.Body = http.MaxBytesReader(w, r.Body, 260<<10)
		if validStudioInput(r, &in) {
			result, err = service.SaveVisual(r.Context(), id, app, in)
		} else {
			err = persistence.ErrLibraryInput
		}
	case http.MethodDelete:
		var in struct {
			Revision int64 `json:"revision"`
		}
		r.Body = http.MaxBytesReader(w, r.Body, 1024)
		if validStudioInput(r, &in) {
			err = service.DeleteVisual(r.Context(), id, app, in.Revision)
		} else {
			err = persistence.ErrLibraryInput
		}
		result = map[string]bool{"deleted": err == nil}
	}
	switch {
	case errors.Is(err, persistence.ErrLibraryInput):
		writeError(w, 400, "invalid_visual", "Check the visual reply, name and saved values.")
	case errors.Is(err, persistence.ErrLibraryConflict):
		writeError(w, 409, "visual_conflict", "This copy changed in another window. Reopen it before saving.")
	case err != nil:
		writeError(w, 500, "visual_unavailable", "Could not access saved visuals.")
	default:
		writeJSON(w, 200, result)
	}
}
