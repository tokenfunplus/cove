package api

import (
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
)

func (server *Server) suggestChatApps(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Instruction string     `json:"instruction"`
		Panels      [][]string `json:"panels"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 80<<10)
	if err := decodeJSON(r, &input); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Provide a short instruction and supported panel examples.")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, chat.SuggestApps(input.Instruction, input.Panels))
}
