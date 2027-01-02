package api

import (
	"errors"
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/studio"
)

func (s *Server) studioSearch(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	service := s.studio
	if service == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "Studio search is unavailable.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 8<<10)
	var input studio.Query
	if !validJSONBody(r, &input) {
		writeError(w, http.StatusBadRequest, "validation", "Check the search request.")
		return
	}
	results, err := service.Search(r.Context(), input)
	switch {
	case errors.Is(err, studio.ErrQuery):
		writeError(w, http.StatusBadRequest, "validation", "Choose a search source and enter up to 256 characters.")
	case err != nil:
		writeError(w, http.StatusServiceUnavailable, "unavailable", "Local search is unavailable. Try a more specific phrase.")
	default:
		writeJSON(w, http.StatusOK, results)
	}
}
