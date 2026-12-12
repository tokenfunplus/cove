package api

import (
	"io"
	"net/http"
	"net/url"

	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
)

func nativeImportOwner(token string) string { return "launcher:" + token }

func (s *Server) stageBrowserImport(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		writeError(w, http.StatusServiceUnavailable, "apps_unavailable", "Mini Apps are unavailable.")
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 33<<20))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_package", "The App package could not be read within the size limit.")
		return
	}
	pkg, err := appruntime.ReadArchive(raw)
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	token, err := s.security.MintLaunchToken()
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	preview, err := s.browserAppsRuntime.Preview(nativeImportOwner(token), pkg)
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	query := url.Values{"token": {token}, "intent": {"review-app"}, "review": {preview.ID}}
	browserReply(w, map[string]string{"url": "/launch?" + query.Encode()}, nil)
}

func (s *Server) browserImportReview(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		writeError(w, http.StatusServiceUnavailable, "apps_unavailable", "Mini Apps are unavailable.")
		return
	}
	session, _ := localsecurity.SessionFromRequest(r)
	preview, err := s.browserAppsRuntime.ReadPreview(session.ID, r.PathValue("review"))
	browserReply(w, preview, err)
}
