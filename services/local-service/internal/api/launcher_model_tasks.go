package api

import (
	"context"
	"io"
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

type launcherModelTasks interface {
	LocalModels() ([]localmodels.Status, error)
	CancelLocalModel(context.Context, string) error
}

type launcherModel struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type launcherDownload struct {
	launcherModel
	Downloaded int64 `json:"downloaded_bytes"`
	Bytes      int64 `json:"bytes"`
}

func (server *Server) launcherModelTasks(writer http.ResponseWriter, request *http.Request) {
	writer.Header().Set("Cache-Control", "no-store")
	service, ok := server.chat.(launcherModelTasks)
	if !ok {
		writeError(writer, http.StatusServiceUnavailable, "unavailable", "Local model tasks are unavailable.")
		return
	}
	statuses, err := service.LocalModels()
	if err != nil {
		writeError(writer, http.StatusServiceUnavailable, "unavailable", "Local model tasks are unavailable.")
		return
	}
	response := struct {
		Working   bool               `json:"working"`
		Downloads []launcherDownload `json:"downloads"`
		VoiceNote *launcherModel     `json:"voice_note_model,omitempty"`
	}{Working: server.chat.HasActiveGenerationBatch(), Downloads: []launcherDownload{}}
	for _, status := range statuses {
		model := launcherModel{ID: status.ID, Name: status.Name}
		if status.State == "downloading" {
			response.Downloads = append(response.Downloads, launcherDownload{
				launcherModel: model,
				Downloaded:    status.Downloaded,
				Bytes:         status.Bytes,
			})
		}
		// The registry orders the preferred transcription model first.
		if response.VoiceNote == nil && status.Role == "transcription" && status.State == "installed" && status.RuntimeReady {
			response.VoiceNote = &model
		}
	}
	writeJSON(writer, http.StatusOK, response)
}

func (server *Server) launcherCancelDownload(writer http.ResponseWriter, request *http.Request) {
	writer.Header().Set("Cache-Control", "no-store")
	service, ok := server.chat.(launcherModelTasks)
	if !ok {
		writeError(writer, http.StatusServiceUnavailable, "unavailable", "Local model tasks are unavailable.")
		return
	}
	if err := service.CancelLocalModel(request.Context(), request.PathValue("model")); err != nil {
		writeError(writer, http.StatusConflict, "local_model", "Cove could not stop this download.")
		return
	}
	writer.WriteHeader(http.StatusNoContent)
}

func (server *Server) launcherVoiceNote(writer http.ResponseWriter, request *http.Request) {
	writer.Header().Set("Cache-Control", "no-store")
	service, ok := server.chat.(localFileProcessor)
	if !ok {
		writeError(writer, http.StatusServiceUnavailable, "unavailable", "Local transcription is unavailable.")
		return
	}
	model, err := localmodels.Lookup(request.PathValue("model"))
	if err != nil || model.Role != "transcription" {
		writeError(writer, http.StatusBadRequest, "validation", "Choose an installed transcription model.")
		return
	}
	if request.Header.Get("Content-Type") != "audio/mp4" {
		writeError(writer, http.StatusUnsupportedMediaType, "validation", "Choose a Cove voice recording.")
		return
	}
	recording, err := io.ReadAll(http.MaxBytesReader(writer, request.Body, localmodels.MaxProcessingAudioBytes))
	if err != nil || len(recording) == 0 {
		writeError(writer, http.StatusBadRequest, "validation", "Record a voice note within the audio size limit.")
		return
	}
	result, err := service.ProcessLocalFile(request.Context(), model.ID, documents.Input{Name: "Voice Note.m4a", Data: recording}, "")
	if err != nil {
		writeError(writer, http.StatusBadRequest, "local_processing", err.Error())
		return
	}
	writeJSON(writer, http.StatusOK, result)
}
