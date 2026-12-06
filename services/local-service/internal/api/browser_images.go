package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func (s *Server) browserPixelModel(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	var input struct {
		Generation       uint64  `json:"generation"`
		Revision         uint64  `json:"revision"`
		Model            *string `json:"model"`
		ApprovalRevision *uint64 `json:"approvalRevision"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1024)
	if !appInput(w, r, &input) {
		return
	}
	if input.Model == nil {
		writeError(w, 400, "validation", "Choose a pixel model or clear the saved model.")
		return
	}
	var expected uint64
	if input.ApprovalRevision != nil {
		expected = *input.ApprovalRevision
	} else if *input.Model != "" {
		writeError(w, 400, "validation", "Provide the reviewed pixel approval revision.")
		return
	}
	revision, err := s.browserAppsRuntime.SetPixelModel(r.PathValue("copy"), input.Generation, input.Revision, *input.Model, expected)
	if errors.Is(err, persistence.ErrPixelModelApprovalChanged) {
		writeError(w, http.StatusConflict, "stale_pixel_approval", err.Error())
		return
	}
	browserReply(w, struct {
		Model            string `json:"model"`
		ApprovalRevision uint64 `json:"approvalRevision"`
	}{*input.Model, revision}, err)
}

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
	if op != "recognize" && op != "generate" && op != "generate-pixel" {
		writeError(w, 400, "validation", "Unsupported image operation.")
		return
	}
	limit := int64(16 << 10)
	if op == "recognize" {
		limit = 6 << 20
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	var input struct {
		Generation       uint64  `json:"generation"`
		Revision         uint64  `json:"revision"`
		Model            string  `json:"model"`
		ApprovalRevision *uint64 `json:"approvalRevision,omitempty"`
		Prompt           string  `json:"prompt"`
		PNG              []byte  `json:"png_base64,omitempty"`
	}
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(&struct{}{}) != io.EOF {
		writeError(w, 400, "validation", "Invalid image request.")
		return
	}
	if op == "generate-pixel" {
		if input.PNG != nil {
			writeError(w, 400, "validation", "Provide a description for the approved pixel model.")
			return
		}
		copyID := r.PathValue("copy")
		model, approvalRevision, err := rt.ApprovedPixelModel(copyID, input.Generation, input.Revision)
		if err != nil {
			browserReply(w, nil, err)
			return
		}
		if input.Model != model.ID || input.ApprovalRevision == nil || *input.ApprovalRevision != approvalRevision {
			writeError(w, http.StatusConflict, "stale_pixel_approval", persistence.ErrPixelModelApprovalChanged.Error())
			return
		}
		png, err := host.GenerateLocalImage(r.Context(), model.ID, input.Prompt)
		if err != nil {
			browserReply(w, nil, err)
			return
		}
		current, currentApprovalRevision, err := rt.ApprovedPixelModel(copyID, input.Generation, input.Revision)
		if err != nil {
			browserReply(w, nil, err)
			return
		}
		if currentApprovalRevision != approvalRevision || current.ID != model.ID {
			writeError(w, http.StatusConflict, "stale_pixel_approval", persistence.ErrPixelModelApprovalChanged.Error())
			return
		}
		browserReply(w, struct {
			PNG  []byte `json:"png_base64"`
			Size int    `json:"size"`
		}{png, model.SpriteSize}, nil)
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
