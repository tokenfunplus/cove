package api

import (
	"net/http"
	"strings"
)

func (s *Server) usageReport(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if service := s.library; service != nil {
		if report, err := service.UsageReport(r.Context()); err == nil {
			writeJSON(w, 200, report)
			return
		}
	}
	writeError(w, 503, "unavailable", "Usage report unavailable.")
}

func (s *Server) branchLinks(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if service := s.library; service != nil {
		if links, err := service.BranchLinks(r.Context()); err == nil {
			writeJSON(w, 200, links)
			return
		}
	}
	writeError(w, 503, "unavailable", "Branch index unavailable.")
}
func (s *Server) relatedMemories(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var input struct {
		Project string `json:"project"`
		Query   string `json:"query"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 16384)
	if !validJSONBody(r, &input) || len(input.Project) > 128 || strings.TrimSpace(input.Query) == "" {
		writeError(w, 400, "invalid_request", "Enter a shorter search.")
		return
	}
	if service := s.library; service != nil {
		if result, e := service.RelatedMemories(r.Context(), input.Project, input.Query); e == nil {
			writeJSON(w, 200, result)
			return
		}
	}
	writeError(w, 503, "unavailable", "Memory search unavailable.")
}
