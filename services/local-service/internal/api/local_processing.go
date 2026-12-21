package api

import (
	"context"
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

type localFileProcessor interface {
	ProcessLocalFile(context.Context, string, documents.Input, string) (localmodels.Processed, error)
}

type localProcessingInput struct {
	documents.Input
	Language string `json:"language,omitempty"`
}

func (server *Server) processLocalFile(writer http.ResponseWriter, request *http.Request) {
	service, ok := server.chat.(localFileProcessor)
	if !ok {
		writeError(writer, http.StatusServiceUnavailable, "unavailable", "Local file processing is unavailable.")
		return
	}
	model := request.PathValue("model")
	limit := int64(6 << 20)
	if entry, err := localmodels.Lookup(model); err == nil && entry.Role == "transcription" {
		limit = 22 << 20
	}
	request.Body = http.MaxBytesReader(writer, request.Body, limit)
	var input localProcessingInput
	if decodeJSON(request, &input) != nil {
		writeError(writer, http.StatusBadRequest, "validation", "Choose a supported local file within the size limit.")
		return
	}
	result, err := service.ProcessLocalFile(request.Context(), model, input.Input, input.Language)
	if err != nil {
		writeError(writer, http.StatusBadRequest, "local_processing", err.Error())
		return
	}
	writer.Header().Set("Cache-Control", "no-store")
	writeJSON(writer, http.StatusOK, result)
}

func (server *Server) browserProcessing(writer http.ResponseWriter, request *http.Request) {
	runtime := server.browserAppsRuntime
	service, ok := server.chat.(localFileProcessor)
	if runtime == nil || !ok {
		writeError(writer, http.StatusServiceUnavailable, "unavailable", "Local file processing is unavailable.")
		return
	}
	method := request.PathValue("operation")
	var model string
	var limit int64 = 6 << 20
	switch method {
	case "speech.transcribe", "speech.record":
		model, limit = localmodels.WhisperSmallID, 22<<20
	case "images.extractText":
		model = localmodels.OCRModelID
	case "images.removeBackground":
		model = localmodels.BackgroundModelID
	default:
		writeError(writer, http.StatusNotFound, "not_found", "This local processing operation is unavailable.")
		return
	}
	request.Body = http.MaxBytesReader(writer, request.Body, limit)
	var input struct {
		localProcessingInput
		Model      string `json:"model,omitempty"`
		Generation uint64 `json:"generation"`
		Revision   uint64 `json:"revision"`
	}
	if decodeJSON(request, &input) != nil {
		writeError(writer, http.StatusBadRequest, "validation", "Invalid local file request.")
		return
	}
	if input.Model != "" && input.Model != model {
		entry, err := localmodels.Lookup(input.Model)
		if (method != "speech.transcribe" && method != "speech.record") || err != nil || entry.Role != "transcription" {
			writeError(writer, http.StatusBadRequest, "validation", "Choose a model for this local tool.")
			return
		}
		model = entry.ID
	}
	check := func() error {
		return runtime.CheckHostReview(request.PathValue("copy"), input.Generation, input.Revision, method)
	}
	if err := check(); err != nil {
		browserReply(writer, nil, err)
		return
	}
	result, err := service.ProcessLocalFile(request.Context(), model, input.Input, input.Language)
	if err == nil {
		err = check()
	}
	browserReply(writer, result, err)
}

type localToolRunner interface {
	RunLocalTool(context.Context, string, localmodels.ToolInput) (localmodels.ToolResult, error)
}

func (s *Server) runLocalTool(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	method := r.PathValue("operation")
	id, ok := localmodels.ToolModel(method)
	if !ok {
		writeError(w, 404, "not_found", "Unknown local tool.")
		return
	}
	service, ok := s.chat.(localToolRunner)
	if !ok {
		writeError(w, 503, "unavailable", "Local tools are unavailable.")
		return
	}
	var input struct {
		localmodels.ToolInput
		Generation uint64 `json:"generation,omitempty"`
		Revision   uint64 `json:"revision,omitempty"`
	}
	limit := int64(23 << 20)
	if id == localmodels.RerankID {
		limit = 256 << 10
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	if decodeJSON(r, &input) != nil {
		writeError(w, 400, "validation", "Invalid local tool parameters or file size.")
		return
	}
	copyID := r.PathValue("copy")
	authorize := func() bool {
		if copyID == "" {
			return true
		}
		if s.browserAppsRuntime == nil {
			writeError(w, 503, "unavailable", "App tools are unavailable.")
			return false
		}
		if err := s.browserAppsRuntime.CheckHostReview(copyID, input.Generation, input.Revision, method); err != nil {
			browserReply(w, nil, err)
			return false
		}
		return true
	}
	if !authorize() {
		return
	}
	result, err := service.RunLocalTool(r.Context(), method, input.ToolInput)
	if !authorize() {
		return
	}
	if err != nil {
		writeError(w, 400, "local_processing", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}
