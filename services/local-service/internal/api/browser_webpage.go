package api

import (
	"context"
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
)

func (s *Server) browserReadWebpage(w http.ResponseWriter, r *http.Request) {
	rt := s.browserAppsRuntime
	host, ok := s.chat.(interface {
		ReadAppWebpage(context.Context, string) (chat.AppWebpage, error)
	})
	if rt == nil || !ok {
		writeError(w, 503, "unavailable", "Webpage reading is unavailable.")
		return
	}
	var input struct {
		Generation uint64 `json:"generation"`
		Revision   uint64 `json:"revision"`
		URL        string `json:"url"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32<<10)
	if !appInput(w, r, &input) {
		return
	}
	check := func() error {
		return rt.CheckHostReview(r.PathValue("copy"), input.Generation, input.Revision, "web.readPage")
	}
	if err := check(); err != nil {
		browserReply(w, nil, err)
		return
	}
	result, err := host.ReadAppWebpage(r.Context(), input.URL)
	if err == nil {
		err = check()
	}
	browserReply(w, result, err)
}
