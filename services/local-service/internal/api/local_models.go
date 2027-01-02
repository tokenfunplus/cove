package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/retrieval"
)

type localChatOption struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Vision bool   `json:"vision,omitempty"`
}

func (s *Server) localChatOptions() ([]localChatOption, error) {
	service := s.features.ModelCatalog
	if service == nil {
		return nil, errors.New("local models are unavailable")
	}
	models, err := service.LocalModels()
	if err != nil {
		return nil, err
	}
	options := []localChatOption{}
	for _, model := range models {
		if model.State == "installed" && model.RuntimeReady && localmodels.IsChatModel(model.ID) {
			options = append(options, localChatOption{ID: model.ID, Name: model.Name, Vision: model.ID == localmodels.InternVLID || model.ID == localmodels.SmolVLMID})
		}
	}
	return options, nil
}

type projectLocalChat interface {
	ListProjectDocuments(context.Context, string) ([]persistence.LocalDocument, error)
	ReindexProjectDocumentWithModel(context.Context, string, string, string) error
	SearchProjectDocumentsWithModel(context.Context, string, []string, string, string, retrieval.SearchOptions) (retrieval.Results, error)
	PrepareProjectSourcesWithModel(context.Context, string, string, []retrieval.Selection, string) ([]chat.PreparedWebSource, error)
	SetProjectSourceUsage(context.Context, string, string, int64, string) (persistence.Project, error)
}

type modelManagement interface {
	LocalModels() ([]localmodels.Status, error)
	WordTimingLocales(context.Context) []string
	InstallLocalModel(string) error
	CancelLocalModel(context.Context, string) error
	RemoveLocalModel(context.Context, string) error
}

type localDocuments interface {
	ListLocalDocuments(context.Context) ([]persistence.LocalDocument, error)
	ImportLocalDocumentWithModel(context.Context, documents.Input, string, bool) error
	ReindexLocalDocumentWithModel(context.Context, string, string) error
	DeleteLocalDocument(context.Context, string) error
	SearchLocalDocumentsWithModel(context.Context, []string, string, string, retrieval.SearchOptions) (retrieval.Results, error)
	PrepareLocalSourcesWithModel(context.Context, string, []retrieval.Selection, string) ([]chat.PreparedWebSource, error)
}

func (server *Server) localModelCommand(writer http.ResponseWriter, request *http.Request) {
	service := server.features.ModelManagement
	if service == nil {
		writeError(writer, 503, "unavailable", "Local inference is unavailable.")
		return
	}
	var err error
	if request.Method == http.MethodGet {
		var statuses []localmodels.Status
		statuses, err = service.LocalModels()
		if err == nil {
			if values := request.URL.Query()["word_timing"]; len(values) == 1 && values[0] == "1" {
				writer.Header().Set("Cache-Control", "no-store")
				for i := range statuses {
					if statuses[i].ID == localmodels.SegmentsID {
						statuses[i].WordTiming = service.WordTimingLocales(request.Context())
						break
					}
				}
			}
			writeJSON(writer, 200, statuses)
			return
		}
	} else if request.Method == http.MethodDelete {
		err = service.RemoveLocalModel(request.Context(), request.PathValue("model"))
	} else if request.PathValue("action") == "cancel" {
		err = service.CancelLocalModel(request.Context(), request.PathValue("model"))
	} else if request.PathValue("action") == "install" {
		err = service.InstallLocalModel(request.PathValue("model"))
	} else {
		writeError(writer, 404, "not_found", "This local model action is unavailable.")
		return
	}
	if err != nil {
		writeError(writer, 400, "local_model", err.Error())
		return
	}
	writer.WriteHeader(http.StatusNoContent)
}

func (server *Server) localDocumentCommand(writer http.ResponseWriter, request *http.Request) {
	service := server.features.LocalDocuments
	if service == nil {
		writeError(writer, 503, "unavailable", "Local documents are unavailable.")
		return
	}
	writer.Header().Set("Cache-Control", "no-store")
	var err error
	project := request.URL.Query().Get("project_id")
	model := request.URL.Query().Get("embedding_model")
	projectService := server.features.ProjectDocuments
	if project != "" && projectService == nil {
		writeError(writer, 503, "unavailable", "Project document search is unavailable.")
		return
	}
	switch {
	case request.Method == http.MethodGet:
		var items []persistence.LocalDocument
		if project != "" {
			items, err = projectService.ListProjectDocuments(request.Context(), project)
		} else {
			items, err = service.ListLocalDocuments(request.Context())
		}
		if err == nil {
			writeJSON(writer, 200, items)
			return
		}
	case request.Method == http.MethodDelete:
		if project != "" {
			writeError(writer, 400, "validation", "Manage project materials from the project editor.")
			return
		}
		err = service.DeleteLocalDocument(request.Context(), request.PathValue("document"))
	case request.PathValue("action") == "index":
		if project != "" {
			err = projectService.ReindexProjectDocumentWithModel(request.Context(), project, request.PathValue("document"), model)
		} else {
			err = service.ReindexLocalDocumentWithModel(request.Context(), request.PathValue("document"), model)
		}
	case request.URL.Path == "/api/local-documents":
		if project != "" {
			writeError(writer, 400, "validation", "Add project materials from the project editor.")
			return
		}
		request.Body = http.MaxBytesReader(writer, request.Body, 6<<20)
		var input documents.Input
		if decodeJSON(request, &input) != nil {
			writeError(writer, 400, "invalid_attachment", "Choose a document of up to 4 MiB.")
			return
		}
		err = service.ImportLocalDocumentWithModel(request.Context(), input, model, request.URL.Query().Get("scan_pdf") == "true")
	case request.URL.Path == "/api/local-documents/search":
		request.Body = http.MaxBytesReader(writer, request.Body, 16<<10)
		var input struct {
			Documents []string `json:"document_ids"`
			Query     string   `json:"query"`
			retrieval.SearchOptions
		}
		if decodeJSON(request, &input) != nil {
			writeError(writer, 400, "validation", "The document search request is invalid.")
			return
		}
		var result retrieval.Results
		if project != "" {
			result, err = projectService.SearchProjectDocumentsWithModel(request.Context(), project, input.Documents, input.Query, model, input.SearchOptions)
		} else {
			result, err = service.SearchLocalDocumentsWithModel(request.Context(), input.Documents, input.Query, model, input.SearchOptions)
		}
		if errors.Is(err, persistence.ErrInvalidLocalIndex) {
			writeError(writer, 400, "invalid_local_index", err.Error())
			return
		}
		if err == nil {
			writeJSON(writer, 200, result)
			return
		}
	case request.URL.Path == "/api/local-documents/prepare":
		request.Body = http.MaxBytesReader(writer, request.Body, 16<<10)
		var input struct {
			Selections []retrieval.Selection `json:"selections"`
		}
		if decodeJSON(request, &input) != nil {
			writeError(writer, 400, "validation", "The source selection is invalid.")
			return
		}
		session, _ := localsecurity.SessionFromRequest(request)
		var sources []chat.PreparedWebSource
		if project != "" {
			sources, err = projectService.PrepareProjectSourcesWithModel(request.Context(), project, session.ID, input.Selections, model)
		} else {
			sources, err = service.PrepareLocalSourcesWithModel(request.Context(), session.ID, input.Selections, model)
		}
		if err == nil {
			writeJSON(writer, 200, sources)
			return
		}
	default:
		writeError(writer, 404, "not_found", "This local document action is unavailable.")
		return
	}
	if err != nil {
		status := 400
		if errors.Is(err, sql.ErrNoRows) {
			status = 404
		}
		writeError(writer, status, "local_document", err.Error())
		return
	}
	writer.WriteHeader(http.StatusNoContent)
}

func (server *Server) projectSourceUsage(writer http.ResponseWriter, request *http.Request) {
	service := server.features.ProjectDocuments
	if service == nil {
		writeError(writer, 503, "unavailable", "Project materials are unavailable.")
		return
	}
	var input struct {
		Revision int64  `json:"revision"`
		Usage    string `json:"usage"`
	}
	if decodeJSON(request, &input) != nil {
		writeProjectError(writer, persistence.ErrInvalidProject)
		return
	}
	result, err := service.SetProjectSourceUsage(request.Context(), request.PathValue("project"), request.PathValue("source"), input.Revision, input.Usage)
	if err != nil {
		writeProjectError(writer, err)
		return
	}
	writeJSON(writer, 200, result)
}

func (server *Server) generateLocalImage(writer http.ResponseWriter, request *http.Request) {
	service := server.features.Images
	if service == nil {
		writeError(writer, http.StatusServiceUnavailable, "unavailable", "Local image generation is unavailable.")
		return
	}
	request.Body = http.MaxBytesReader(writer, request.Body, 16<<10)
	var input struct {
		Prompt string `json:"prompt"`
	}
	if decodeJSON(request, &input) != nil {
		writeError(writer, http.StatusBadRequest, "validation", "Enter an image description of up to 1,000 characters.")
		return
	}
	data, err := service.GenerateLocalImage(request.Context(), request.PathValue("model"), input.Prompt)
	if err != nil {
		writeError(writer, http.StatusBadRequest, "local_image", err.Error())
		return
	}
	writer.Header().Set("Cache-Control", "no-store")
	writeJSON(writer, http.StatusOK, struct {
		PNG []byte `json:"png_base64"`
	}{PNG: data})
}
