package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/workspace"
)

func (s *Server) getSettings(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if s.preferences != nil {
		if v, err := s.preferences.Read(r.Context()); err == nil {
			writeJSON(w, http.StatusOK, v)
			return
		}
	}
	writeError(w, 500, "internal_error", "Workspace settings are unavailable.")
}

// Omitted values keep their current value. Only sampling parameters accept null.
func patchField[T any](raw json.RawMessage, dst **T, nullable bool) bool {
	if raw == nil {
		return true
	}
	if !nullable && bytes.Equal(raw, []byte("null")) {
		return false
	}
	var v T
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&v) != nil {
		return false
	}
	*dst = &v
	return true
}

var settingsRevision = regexp.MustCompile(`^[a-f0-9]{64}$`)

func decodeSettingsPatch(r *http.Request) (workspace.Patch, bool) {
	var p workspace.Patch
	var fields map[string]json.RawMessage
	if !validJSONBody(r, &fields) || len(fields) == 0 {
		return p, false
	}
	for key, raw := range fields {
		var ok bool
		switch key {
		case "revision":
			ok = json.Unmarshal(raw, &p.Revision) == nil && settingsRevision.MatchString(p.Revision)
		case "theme":
			ok = patchField(raw, &p.Theme, false)
		case "locale":
			ok = patchField(raw, &p.Locale, false)
		case "system_prompt":
			ok = patchField(raw, &p.SystemPrompt, false)
		case "temperature":
			ok = patchField(raw, &p.Temperature, true)
		case "top_p":
			ok = patchField(raw, &p.TopP, true)
		case "max_tokens":
			ok = patchField(raw, &p.MaxTokens, true)
		case "active_model_set":
			ok = patchField(raw, &p.ActiveModelSet, false)
		}
		if !ok {
			return p, false
		}
	}
	return p, p.Revision != ""
}

func (s *Server) updateSettings(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if s.preferences == nil {
		writeError(w, 500, "internal_error", "Workspace settings are unavailable.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 128<<10)
	patch, ok := decodeSettingsPatch(r)
	if !ok {
		writeError(w, 400, "validation", "The workspace settings are invalid.")
		return
	}
	saved, err := s.preferences.Update(r.Context(), patch)
	switch {
	case errors.Is(err, workspace.ErrInUse):
		writeError(w, 409, "generation_batch_in_progress", "Wait for the active Generation Batch to finish before changing the Active Model Set.")
	case errors.Is(err, workspace.ErrChanged):
		writeError(w, 409, "settings_changed", "Settings changed in another window. Review the latest values and try again.")
	case errors.Is(err, persistence.ErrInvalidSettings):
		writeError(w, 400, "validation", "The workspace settings are invalid.")
	case err != nil:
		writeError(w, 500, "internal_error", "Workspace settings could not be saved.")
	default:
		writeJSON(w, 200, saved)
	}
}
