package api

import (
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
)

func (server *Server) predictFollowUp(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var input chat.PredictionRequest
	r.Body = http.MaxBytesReader(w, r.Body, 2048)
	if decodeJSON(r, &input) != nil || input.ConversationID == "" || input.GenerationID == "" {
		writeError(w, http.StatusBadRequest, "invalid_request", "Provide a conversation and completed generation.")
		return
	}
	service := server.features.Prediction
	if service == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	session, _ := localsecurity.SessionFromRequest(r)
	result := service.PredictFollowUp(r.Context(), session.ID, r.PathValue("id"), input)
	writeJSON(w, http.StatusOK, result)
}
