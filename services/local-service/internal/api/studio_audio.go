package api

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

// Stop at the segment limit while decoding. The request budget allows for a
// large base64 file and could otherwise fit millions of tiny JSON objects.
func decodeStudioAudio(r *http.Request) (persistence.StudioAudioInput, error) {
	var in struct {
		File     documents.Input `json:"file"`
		Segments json.RawMessage `json:"segments"`
	}
	var save persistence.StudioAudioInput
	if !validJSONBody(r, &in) {
		return save, persistence.ErrAudioInput
	}
	decoder := json.NewDecoder(bytes.NewReader(in.Segments))
	decoder.DisallowUnknownFields()
	if token, err := decoder.Token(); err != nil || token != json.Delim('[') {
		return save, persistence.ErrAudioInput
	}
	save.File = in.File
	for decoder.More() {
		var part struct {
			Start *float64 `json:"start"`
			End   float64  `json:"end"`
			Text  string   `json:"text"`
		}
		if len(save.Segments) >= persistence.MaxAudioSegments || decoder.Decode(&part) != nil || part.Start == nil {
			return save, persistence.ErrAudioInput
		}
		save.Segments = append(save.Segments, persistence.AudioSegment{Start: *part.Start, End: part.End, Text: part.Text})
	}
	return save, nil
}

// Only the detail route returns the original, as base64 in authenticated JSON.
func (s *Server) studioAudio(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	service := s.library
	if service == nil {
		writeError(w, 503, "unavailable", "Saved recordings are unavailable.")
		return
	}
	var result any
	var err error
	id := r.PathValue("recording")
	switch r.Method {
	case http.MethodPost:
		r.Body = http.MaxBytesReader(w, r.Body, documents.MaxRequestBytes)
		var save persistence.StudioAudioInput
		save, err = decodeStudioAudio(r)
		if err == nil {
			result, err = service.SaveStudioAudio(r.Context(), save)
		}
	case http.MethodDelete:
		err = service.DeleteStudioAudio(r.Context(), id)
	default:
		if id == "" {
			result, err = service.ListStudioAudio(r.Context())
		} else {
			result, err = service.ReadStudioAudio(r.Context(), id)
		}
	}
	switch {
	case errors.Is(err, persistence.ErrAudioInput):
		writeError(w, 400, "invalid_audio", "Choose a supported recording up to 16 MiB with a timed transcript of up to five minutes.")
	case errors.Is(err, persistence.ErrAudioFull):
		writeError(w, 409, "audio_full", "Remove a saved recording before adding another. The limit is 32.")
	case errors.Is(err, sql.ErrNoRows):
		writeError(w, 404, "not_found", "This recording is no longer available.")
	case err != nil:
		writeError(w, 503, "unavailable", "Could not access saved recordings.")
	case r.Method == http.MethodDelete:
		w.WriteHeader(http.StatusNoContent)
	default:
		writeJSON(w, 200, result)
	}
}
