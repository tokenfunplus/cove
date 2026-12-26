package api

import (
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
)

type extensionHandoff = localsecurity.ExtensionHandoff

func (s *Server) extensionContinue(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	// Never accept a desktop destination from Chrome. The same checks as a
	// turn read bind both the pairing's default chat and optional thread.
	if _, ok := s.extensionBatch(w, r, grant); ok {
		s.issueExtensionHandoff(w, grant, extensionHandoff{Kind: "conversation", ConversationID: grant.ConversationID})
	}
}

func (s *Server) issueExtensionHandoff(w http.ResponseWriter, grant localsecurity.ExtensionGrant, value extensionHandoff) {
	w.Header().Set("Cache-Control", "no-store")
	id, ok := s.extensionAccess.StageHandoff(grant, value)
	if !ok {
		writeError(w, http.StatusUnauthorized, "extension_disconnected", "Reconnect the extension in Cove Settings.")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"handoff_id": id})
}

func (s *Server) claimExtensionTask(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	session, _ := localsecurity.SessionFromRequest(r)
	task, ok := s.extensionAccess.ClaimTask(session.ID)
	if !ok {
		writeError(w, http.StatusGone, "handoff_expired", "Open the task again from Ask Cove in Chrome.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"conversation_id": task.ConversationID, "text": task.Text})
}
