package api

import (
	"net/http"
	"strings"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func (s *Server) extensionClippingRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST "+extensionPrefix+"clippings/pdf", s.requireExtension(s.extensionClippingPDF))
	mux.HandleFunc("GET "+extensionPrefix+"clippings/projects", s.requireExtension(s.extensionClippingProjects))
	mux.HandleFunc("POST "+extensionPrefix+"clippings/projects/{project}", s.requireExtension(s.extensionAddClippingProjectSource))
}

func (s *Server) extensionClippingPDF(w http.ResponseWriter, r *http.Request, _ localsecurity.ExtensionGrant) {
	var input documents.Input
	r.Body = http.MaxBytesReader(w, r.Body, 6<<20)
	if decodeJSON(r, &input) != nil || !strings.HasSuffix(strings.ToLower(input.Name), ".pdf") ||
		len(input.Data) == 0 || len(input.Data) > documents.MaxFileBytes {
		writeError(w, http.StatusBadRequest, "invalid_pdf", "Choose a PDF file up to 4 MiB.")
		return
	}
	snapshot, err := s.chat.PreviewAttachment(r.Context(), input)
	if err != nil {
		writeGenerationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, snapshot)
}

func (s *Server) extensionClippingProjects(w http.ResponseWriter, r *http.Request, _ localsecurity.ExtensionGrant) {
	service, ok := s.chat.(chat.ProjectChat)
	if !ok {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "Projects are unavailable.")
		return
	}
	projects, err := service.ListProjects(r.Context())
	if err != nil {
		writeProjectError(w, err)
		return
	}
	type choice struct {
		ID        string `json:"id"`
		Name      string `json:"name"`
		Revision  int64  `json:"revision"`
		LocalOnly bool   `json:"local_only"`
	}
	choices := make([]choice, 0, len(projects))
	for _, project := range projects {
		choices = append(choices, choice{project.ID, project.Name, project.Revision, project.LocalOnly})
	}
	writeJSON(w, http.StatusOK, choices)
}

func (s *Server) extensionAddClippingProjectSource(w http.ResponseWriter, r *http.Request, _ localsecurity.ExtensionGrant) {
	service, ok := s.chat.(chat.ProjectChat)
	if !ok {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "Projects are unavailable.")
		return
	}
	var input struct {
		Revision  int64  `json:"revision"`
		Markdown  string `json:"markdown"`
		LocalOnly *bool  `json:"local_only"`
	}
	// JSON escapes can use six bytes per character. The document parser and
	// project store apply the same text and source limits as Cove.
	r.Body = http.MaxBytesReader(w, r.Body, 6*documents.MaxTextCharacters+1024)
	if decodeJSON(r, &input) != nil || input.Revision < 1 || strings.TrimSpace(input.Markdown) == "" {
		writeProjectError(w, persistence.ErrInvalidProject)
		return
	}
	file := documents.Input{Name: "Reading Inbox clippings.md", Data: []byte(input.Markdown)}
	// Earlier extension builds did not display or send a privacy setting.
	var reviewedPolicy []bool
	if input.LocalOnly != nil {
		reviewedPolicy = []bool{*input.LocalOnly}
	}
	_, err := service.AddProjectSource(r.Context(), r.PathValue("project"), input.Revision, file, "", "", reviewedPolicy...)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
