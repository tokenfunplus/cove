package api

import (
	"errors"
	"net/http"
	"path"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
)

func desktopSearchModel(model localmodels.Model) bool {
	return model.Role == "embedding"
}

type desktopMatch struct {
	Text  string  `json:"text"`
	Score float64 `json:"score"`
	Page  int     `json:"page,omitempty"`
}

func (s *Server) desktopSearch(w http.ResponseWriter, r *http.Request, grant localsecurity.DesktopGrant) {
	var in struct {
		Model string `json:"model_id"`
		Name  string `json:"name"`
		Data  string `json:"data_base64"`
		Query string `json:"query"`
	}
	valid := desktopUploadJSON(w, r, grant, desktopFileJSONLimit(documents.MaxFileBytes), &in)
	if !desktopRequestActive(w, r, grant) {
		return
	}
	if !valid || !desktopFilename(in.Name) || strings.TrimSpace(in.Query) == "" || utf8.RuneCountInString(in.Query) > 400 || strings.ContainsRune(in.Query, 0) {
		writeError(w, 400, "invalid_request", "Send one document and a query of up to 400 characters.")
		return
	}
	ext := strings.ToLower(path.Ext(in.Name))
	switch ext {
	case ".txt", ".md", ".markdown", ".pdf":
	default:
		writeError(w, 400, "invalid_file", "Choose a UTF-8 text, Markdown or text-based PDF document.")
		return
	}
	data, ok := desktopFileBytes(in.Data, documents.MaxFileBytes)
	if !ok {
		writeError(w, 400, "invalid_file", "Choose a document of up to 4 MiB.")
		return
	}
	if !s.requireDesktopModel(w, r, grant, in.Model, "search") {
		return
	}
	service := s.features.DesktopSearch
	if service == nil {
		writeError(w, 503, "unavailable", "Local document search is unavailable.")
		return
	}
	results, err := service.SearchDesktopDocument(r.Context(), in.Model, documents.Input{Name: "input" + ext, Data: data}, in.Query)
	if !desktopRequestActive(w, r, grant) {
		return
	}
	if errors.Is(err, documents.ErrInvalidDocument) {
		writeError(w, 400, "invalid_file", "Choose a readable text document or text-based PDF within the extraction limits.")
		return
	}
	matches := make([]desktopMatch, 0, len(results.Hits))
	for _, hit := range results.Hits {
		item := desktopMatch{Text: hit.Text, Score: hit.Score}
		// A chunk can span multiple pages. Only report an unambiguous page.
		if parts := hit.Source.Sections; ext == ".pdf" && len(parts) == 1 {
			if number, ok := strings.CutPrefix(parts[0].ID, "P"); ok {
				item.Page, _ = strconv.Atoi(number)
			}
		}
		matches = append(matches, item)
	}
	s.desktopToolReply(w, r, grant, in.Model, "search", map[string][]desktopMatch{"matches": matches}, err)
}
