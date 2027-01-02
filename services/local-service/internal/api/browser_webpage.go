package api

import (
	"net/http"
)

func (s *Server) browserReadWebpage(w http.ResponseWriter, r *http.Request) {
	rt := s.browserAppsRuntime
	host := s.features.Webpage
	if rt == nil || host == nil {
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
