package api

import (
	"context"
	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"net/http"
	"strings"
)

func (s *Server) usageReport(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	service, ok := s.chat.(interface {
		UsageReport(context.Context) (persistence.UsageReport, error)
	})
	if ok {
		if report, err := service.UsageReport(r.Context()); err == nil {
			writeJSON(w, 200, report)
			return
		}
	}
	writeError(w, 503, "unavailable", "Usage report unavailable.")
}

func (s *Server) branchLinks(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	service, ok := s.chat.(interface {
		BranchLinks(context.Context) ([]persistence.BranchLink, error)
	})
	if ok {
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
	if !validStudioInput(r, &input) || len(input.Project) > 128 || strings.TrimSpace(input.Query) == "" {
		writeError(w, 400, "invalid_request", "Enter a shorter search.")
		return
	}
	service, ok := s.chat.(interface {
		RelatedMemories(context.Context, string, string) (chat.Related, error)
	})
	if ok {
		if result, e := service.RelatedMemories(r.Context(), input.Project, input.Query); e == nil {
			writeJSON(w, 200, result)
			return
		}
	}
	writeError(w, 503, "unavailable", "Memory search unavailable.")
}
