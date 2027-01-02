package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/intentupdate"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func (s *Server) localSuggestions(w http.ResponseWriter, r *http.Request) {
	service := s.features.Suggestions
	if service == nil {
		writeError(w, 503, "service_unavailable", "Local suggestions are unavailable.")
		return
	}
	var input *struct {
		chat.SuggestionScope
		Skill       persistence.PersonalSkill `json:"skill"`
		Terms       []string                  `json:"terms"`
		ModelID     string                    `json:"model_id"`
		Instruction string                    `json:"instruction"`
		Source      string                    `json:"source"`
		Query       string                    `json:"query"`
		Automatic   bool                      `json:"automatic"`
		Extraction  bool                      `json:"extraction"`
		Semantic    bool                      `json:"semantic"`
		Confirmed   bool                      `json:"confirmed"`
		Memory      persistence.Memory        `json:"memory"`
		ID          string                    `json:"id"`
		Revision    int64                     `json:"revision"`
		persistence.IntentCorrection
	}
	limit := int64(16 << 10)
	if r.PathValue("action") == "transform" {
		limit = 64 << 10
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || input == nil || decoder.Decode(new(any)) != io.EOF {
		writeError(w, 400, "validation", "The local suggestion request is invalid.")
		return
	}
	var result any
	var err error
	ctx, scope := r.Context(), input.SuggestionScope
	switch r.PathValue("action") {
	case "intent-status", "intent-install", "intent-update", "intent-remove":
		if s.intentUpdates == nil {
			writeError(w, 503, "service_unavailable", "Cove Intent updates are unavailable.")
			return
		}
		if r.PathValue("action") == "intent-status" {
			result = s.intentUpdates.Status()
		} else if !input.Confirmed {
			writeError(w, 400, "validation", "Confirm the Cove Intent change.")
			return
		} else if r.PathValue("action") == "intent-install" {
			result, err = s.intentUpdates.Install(ctx)
		} else if r.PathValue("action") == "intent-remove" {
			result, err = s.intentUpdates.Remove()
		} else {
			result, err = s.intentUpdates.Update(ctx)
		}
	case "skills":
		result, err = service.ListSkills(ctx, scope)
	case "save-skill":
		result, err = service.SaveSkill(ctx, scope, input.Skill)
	case "delete-skill":
		err = service.DeleteSkill(ctx, scope, input.ID, input.Revision)
	case "recall":
		result, err = service.Recall(ctx, scope, input.Terms)
	case "prepare-model":
		result = map[string]bool{"ready": service.PrepareLocalTaskModel(ctx, input.ModelID)}
	case "transform":
		var output string
		output, err = service.TransformLocal(ctx, input.ModelID, input.Instruction, input.Source)
		result = map[string]string{"output": output}
	case "inline":
		result, err = service.SuggestInline(ctx, scope, input.Query, input.Automatic, input.Extraction)
	case "inspect":
		result, err = service.InspectSuggestions(ctx, scope, input.Query, input.Semantic)
	case "save":
		result, err = service.SaveMemory(ctx, scope, input.Memory)
	case "delete":
		err = service.DeleteMemory(ctx, scope, input.ID, input.Revision)
	case "prepare":
		session, _ := localsecurity.SessionFromRequest(r)
		result, err = service.PrepareMemory(ctx, scope, session.ID, input.ID, input.Revision)
	case "correct":
		err = service.CorrectIntent(ctx, scope, input.IntentCorrection)
	case "reset":
		if !input.Confirmed {
			writeError(w, 400, "validation", "Confirm clearing the local training examples.")
			return
		}
		err = service.ClearIntentCorrections(ctx, scope)
	default:
		writeError(w, 404, "not_found", "Unknown local suggestion action.")
		return
	}
	switch {
	case err == nil && result == nil:
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusNoContent)
	case err == nil:
		writeJSON(w, http.StatusOK, result)
	case errors.Is(err, intentupdate.ErrState):
		writeError(w, 409, "intent_state", "The installation changed. Check the current model and try again.")
	case errors.Is(err, intentupdate.ErrBusy):
		writeError(w, 409, "intent_busy", "Cove Intent is already updating.")
	case errors.Is(err, intentupdate.ErrUnavailable):
		writeError(w, 502, "intent_unavailable", "Could not reach the model registry. Check your network settings.")
	case errors.Is(err, intentupdate.ErrInvalid):
		writeError(w, 422, "intent_invalid", "The model failed verification or requires a different version of Cove.")
	case errors.Is(err, persistence.ErrMemoryChanged), errors.Is(err, sql.ErrNoRows):
		writeError(w, 409, "memory_changed", "The chat, memory or skill changed. Reopen the dialog to refresh it.")
	case errors.Is(err, chat.ErrLocalStep):
		writeError(w, 400, "validation", "The local step could not finish. Check the installed model, shorten the input or wait for the current task.")
	case errors.Is(err, persistence.ErrInvalidSkill):
		writeError(w, 400, "validation", "Check the skill name, trigger and steps. Each scope supports 64 skills.")
	case errors.Is(err, persistence.ErrMemoryLimit):
		writeError(w, 400, "validation", "This scope has 128 memories. Remove one to save another.")
	case errors.Is(err, persistence.ErrInvalidMemory):
		writeError(w, 400, "validation", "Check the scope and text. Use up to 2,000 characters for a memory or 512 for a correction.")
	case errors.Is(err, documents.ErrInvalidDocument):
		writeError(w, 400, "invalid_attachment", "This memory could not be prepared. Remove unused sources and try again.")
	default:
		writeError(w, 500, "service_unavailable", "Could not complete this local suggestion request.")
	}
}
