package api

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"
	"unicode"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
)

// Authorize before parsing media or reserving local model work. Text generation
// is the original desktop permission, always present on a valid grant.
func (s *Server) desktopOperation(capability string, next desktopHandlerFunc) http.HandlerFunc {
	return s.withDesktopGrant(func(w http.ResponseWriter, r *http.Request, grant localsecurity.DesktopGrant) {
		if capability != "" && !slices.Contains(grant.Capabilities, capability) {
			writeError(w, http.StatusForbidden, "permission_denied", "Pair again with this tool enabled in Cove.")
			return
		}
		finish, ok := grant.Begin(r.Context())
		if !ok {
			if desktopRequestActive(w, r, grant) {
				writeError(w, http.StatusConflict, "busy", "This app already has a local request in progress.")
			}
			return
		}
		defer finish()
		if desktopRequestActive(w, r, grant) {
			next(w, r, grant)
		}
	})
}

func desktopFilename(name string) bool {
	return len(name) <= 255 && strings.TrimSpace(name) != "" && name != "." && name != ".." &&
		!strings.ContainsAny(name, "/\\:") && strings.IndexFunc(name, unicode.IsControl) == -1
}

type desktopToolModel struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Capability string `json:"capability"`
}

func (s *Server) desktopModels(ctx context.Context, capabilities []string) ([]desktopToolModel, error) {
	options := []desktopToolModel{}
	if len(capabilities) == 0 {
		return options, nil
	}
	host, ok := s.chat.(interface {
		LocalModels() ([]localmodels.Status, error)
	})
	if !ok {
		return nil, errors.New("local models are unavailable")
	}
	models, err := host.LocalModels()
	if err != nil {
		return nil, err
	}
	for _, m := range models {
		if m.State != "installed" || !m.RuntimeReady {
			continue
		}
		capability := desktopMediaCapability(m.Model)
		if m.Role == "tts" {
			capability = "speech"
		}
		if m.Model.Projector != nil {
			capability = "vision"
		}
		if desktopSearchModel(m.Model) {
			capability = "search"
		}
		if capability != "" && slices.Contains(capabilities, capability) {
			options = append(options, desktopToolModel{ID: m.ID, Name: m.Name, Capability: capability})
		}
	}
	if slices.Contains(capabilities, "timing") {
		if available, ok := s.chat.(interface {
			WordTimingLocales(context.Context) []string
		}); ok {
			for _, locale := range available.WordTimingLocales(ctx) {
				options = append(options, desktopToolModel{ID: "word-timing-" + locale, Name: "Word timing (" + locale + ")", Capability: "timing"})
			}
		}
	}
	return options, nil
}

func (s *Server) requireDesktopModel(w http.ResponseWriter, r *http.Request, grant localsecurity.DesktopGrant, id, capability string) bool {
	options, err := s.desktopModels(r.Context(), []string{capability})
	if !desktopRequestActive(w, r, grant) {
		return false
	}
	if err != nil {
		writeError(w, 503, "unavailable", "Could not read installed tools.")
		return false
	}
	if !slices.ContainsFunc(options, func(m desktopToolModel) bool { return m.ID == id }) {
		writeError(w, 422, "model_unavailable", "Select an installed local model for this tool.")
		return false
	}
	return true
}

func (s *Server) desktopToolReply(w http.ResponseWriter, r *http.Request, grant localsecurity.DesktopGrant, id, capability string, result any, err error) {
	if !desktopRequestActive(w, r, grant) {
		return
	}
	if err != nil {
		// A model can be removed while parsing a document or waiting for the runtime.
		if s.requireDesktopModel(w, r, grant, id, capability) {
			writeError(w, 502, "processing_failed", "The local model could not process this input.")
		}
		return
	}
	writeJSON(w, 200, result)
}

func (s *Server) desktopTools(w http.ResponseWriter, r *http.Request, grant localsecurity.DesktopGrant) {
	models, err := s.desktopModels(r.Context(), grant.Capabilities)
	if !desktopRequestActive(w, r, grant) {
		return
	}
	if err != nil {
		writeError(w, 503, "unavailable", "Could not read installed tools.")
		return
	}
	writeJSON(w, 200, map[string]any{"capabilities": append([]string{}, grant.Capabilities...), "models": models})
}
