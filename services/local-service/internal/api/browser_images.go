package api

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
)

// The trusted host chooses the model and supplies the user-selected PNG.
// App frames have no session credentials and can only request a review.
func (s *Server) browserImage(w http.ResponseWriter, r *http.Request) {
	rt := s.browserAppsRuntime
	host, ok := s.chat.(interface {
		RecognizeLocalImage(context.Context, string, string, []byte) (string, error)
		GenerateLocalImage(context.Context, string, string) ([]byte, error)
	})
	if rt == nil || !ok {
		writeError(w, 503, "unavailable", "Local image tools are unavailable.")
		return
	}
	op := r.PathValue("operation")
	if op != "recognize" && op != "generate" {
		writeError(w, 400, "validation", "Unsupported image operation.")
		return
	}
	limit := int64(16 << 10)
	if op == "recognize" {
		limit = 6 << 20
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	var input struct {
		Generation uint64 `json:"generation"`
		Revision   uint64 `json:"revision"`
		Model      string `json:"model"`
		Prompt     string `json:"prompt"`
		PNG        []byte `json:"png_base64,omitempty"`
	}
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(&struct{}{}) != io.EOF {
		writeError(w, 400, "validation", "Invalid image request.")
		return
	}
	check := func() error {
		return rt.CheckHostReview(r.PathValue("copy"), input.Generation, input.Revision, "images."+op)
	}
	if err := check(); err != nil {
		browserReply(w, nil, err)
		return
	}
	var result any
	var err error
	switch op {
	case "recognize":
		var answer string
		answer, err = host.RecognizeLocalImage(r.Context(), input.Model, input.Prompt, input.PNG)
		result = map[string]string{"text": answer}
	case "generate":
		if input.PNG != nil {
			writeError(w, 400, "validation", "Provide an image description.")
			return
		}
		var png []byte
		png, err = host.GenerateLocalImage(r.Context(), input.Model, input.Prompt)
		result = map[string][]byte{"png_base64": png}
	}
	if err == nil {
		err = check()
	}
	browserReply(w, result, err)
}
