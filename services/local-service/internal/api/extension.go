package api

import (
	"context"
	"database/sql"
	"errors"
	"net"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

const (
	extensionOrigin      = "chrome-extension://gippdbhdcjhfphgpgmkckelabfkfdjlo"
	storeExtensionOrigin = "chrome-extension://fgillimafbdjcfoaickncnjoiiffgpob"
	extensionPrefix      = "/api/extension/v1/"
	extensionMaxPrompt   = 12000
)

func (s *Server) extensionSettingsRoutes(mux *http.ServeMux, session func(http.Handler) http.Handler) {
	mux.Handle("POST /api/chrome-extension", session(http.HandlerFunc(s.extensionIssueCode)))
	mux.Handle("DELETE /api/chrome-extension", session(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := s.extensionAccess.Revoke(); err != nil {
			writeError(w, 500, "revoke_failed", "Could not remove the remembered grant. Check your data directory.")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})))
}

func (s *Server) extensionHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST "+extensionPrefix+"pair", s.extensionPair)
	mux.HandleFunc("POST "+extensionPrefix+"resume", func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			Nonce []byte `json:"nonce"`
		}
		r.Body = http.MaxBytesReader(w, r.Body, 256)
		if decodeJSON(r, &input) != nil {
			writeError(w, 400, "invalid_nonce", "Invalid request.")
			return
		}
		proof := s.extensionAccess.Proof(input.Nonce)
		if proof == nil {
			writeError(w, 401, "extension_disconnected", "Pair again in Cove.")
			return
		}
		writeJSON(w, 200, map[string]any{"proof": proof})
	})
	mux.HandleFunc("GET "+extensionPrefix+"status", s.requireExtension(s.extensionStatus))
	mux.HandleFunc("DELETE "+extensionPrefix+"connection", s.extensionDisconnect)
	mux.HandleFunc("POST "+extensionPrefix+"turns", s.requireExtension(s.extensionSubmit))
	mux.HandleFunc("GET "+extensionPrefix+"turns/{id}", s.requireExtension(s.extensionRead))
	mux.HandleFunc("GET "+extensionPrefix+"turns/{id}/events", s.requireExtension(s.extensionEvents))
	mux.HandleFunc("POST "+extensionPrefix+"turns/{id}/cancel", s.requireExtension(s.extensionCancel))
	mux.HandleFunc("POST "+extensionPrefix+"turns/{id}/continue", s.requireExtension(s.extensionContinue))
	s.extensionAppRoutes(mux)
	s.extensionClippingRoutes(mux)
	s.extensionSelectionRoutes(mux)
	mux.HandleFunc("POST "+extensionPrefix+"speech", s.requireExtension(s.extensionSpeech))
	mux.HandleFunc("POST "+extensionPrefix+"transcribe/{model}", s.requireExtension(func(w http.ResponseWriter, r *http.Request, _ localsecurity.ExtensionGrant) {
		model, err := localmodels.Lookup(r.PathValue("model"))
		if err != nil || model.Role != "transcription" {
			writeError(w, 400, "invalid_model", "Choose a transcription model.")
			return
		}
		s.processLocalFile(w, r)
	}))
	mux.HandleFunc("POST "+extensionPrefix+"tools/text", s.requireExtension(s.extensionToolText))
	mux.HandleFunc("POST "+extensionPrefix+"reader", s.requireExtension(s.extensionReader))
	mux.HandleFunc("POST "+extensionPrefix+"threads", s.requireExtension(func(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
		id, err := s.withExtensionConversation(r.Context(), func(create createExtensionConversation) (string, error) {
			return s.extensionAccess.NewThread(grant, create)
		})
		if err != nil {
			writeError(w, http.StatusConflict, "thread_unavailable", "Could not start a chat. Pair again after 128 chats.")
			return
		}
		writeJSON(w, http.StatusCreated, map[string]string{"id": id})
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Chrome omits Origin on extension GETs. Require browser-controlled
		// fetch metadata for those reads in addition to the scoped bearer.
		origin := r.Header.Get("Origin")
		extensionRead := origin == "" && r.Method == http.MethodGet &&
			r.Header.Get("Sec-Fetch-Site") == "none" &&
			r.Header.Get("Sec-Fetch-Mode") == "cors" &&
			r.Header.Get("Sec-Fetch-Dest") == "empty"
		if origin != extensionOrigin && origin != storeExtensionOrigin && !extensionRead {
			s.writeSecurityError(w, r, localsecurity.ErrInvalidOrigin)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	})
}

func (s *Server) extensionIssueCode(w http.ResponseWriter, r *http.Request) {
	_, hostPort, err := net.SplitHostPort(r.Host)
	listener, ok := r.Context().Value(http.LocalAddrContextKey).(*net.TCPAddr)
	if err != nil || !ok || !listener.IP.IsLoopback() || hostPort != strconv.Itoa(listener.Port) {
		writeError(w, http.StatusBadRequest, "invalid_host", "Open Cove from the Launcher before pairing.")
		return
	}
	code, err := s.extensionAccess.IssueCode()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "pairing_unavailable", "Cove could not create a pairing code.")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"code":       hostPort + "." + code,
		"expires_in": int(localsecurity.ExtensionPairingTTL.Seconds()),
	})
}

type createExtensionConversation func() (string, error)

// Pair and NewThread validate access before calling create. Chat commits the
// conversation before the grant file is updated, so roll back just that new
// conversation if the operation fails, even if the request was canceled.
func (s *Server) withExtensionConversation(ctx context.Context, use func(createExtensionConversation) (string, error)) (string, error) {
	var createdID string
	result, err := use(func() (string, error) {
		conversation, err := s.chat.CreateBrowserConversation(ctx)
		if err != nil {
			return "", err
		}
		createdID = conversation.ID
		return createdID, nil
	})
	if err == nil {
		return result, nil
	}
	if createdID != "" {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		err = errors.Join(err, s.chat.DeleteConversation(cleanup, createdID))
	}
	return "", err
}

func (s *Server) extensionPair(w http.ResponseWriter, r *http.Request) {
	if s.chat == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "Chat is unavailable.")
		return
	}
	var input struct {
		Code     string `json:"code"`
		Remember bool   `json:"remember,omitempty"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1024)
	if decodeJSON(r, &input) != nil || len(input.Code) != 43 {
		writeError(w, http.StatusBadRequest, "invalid_code", "Enter a current pairing code from Cove.")
		return
	}
	token, err := s.withExtensionConversation(r.Context(), func(create createExtensionConversation) (string, error) {
		return s.extensionAccess.Pair(input.Code, input.Remember, create)
	})
	switch {
	case errors.Is(err, localsecurity.ErrInvalidExtensionCode):
		writeError(w, http.StatusUnauthorized, "invalid_code", "The pairing code has expired or was already used. Create a new code in Cove.")
	case err != nil:
		writeError(w, http.StatusInternalServerError, "pairing_unavailable", "Cove could not connect this extension.")
	default:
		writeJSON(w, http.StatusCreated, map[string]string{"token": token})
	}
}

func (s *Server) extensionDisconnect(w http.ResponseWriter, r *http.Request) {
	token, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !bearer || token == "" {
		writeError(w, http.StatusUnauthorized, "extension_disconnected", "Reconnect the extension in Cove Settings.")
		return
	}
	if r.URL.Query().Get("thread") != "" {
		writeError(w, http.StatusNotFound, "not_found", "This Chrome chat is unavailable.")
		return
	}
	switch err := s.extensionAccess.Disconnect(token); {
	case errors.Is(err, localsecurity.ErrExtensionGrantExpired):
		writeError(w, http.StatusUnauthorized, "extension_disconnected", "Reconnect the extension in Cove Settings.")
	case err != nil:
		writeError(w, http.StatusInternalServerError, "revoke_failed", "Could not remove the remembered grant. Check your data directory and retry.")
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

func (s *Server) requireExtension(next func(http.ResponseWriter, *http.Request, localsecurity.ExtensionGrant)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		grant, ok := s.extensionAccess.Authorize(token)
		if !bearer || !ok {
			writeError(w, http.StatusUnauthorized, "extension_disconnected", "Reconnect the extension in Cove Settings.")
			return
		}
		if id := r.URL.Query().Get("thread"); id != "" {
			if !strings.HasPrefix(r.URL.Path, extensionPrefix+"turns") || !s.extensionAccess.OwnsThread(grant, id) {
				writeError(w, 404, "not_found", "This Chrome chat is unavailable.")
				return
			}
			grant.ConversationID = id
		}
		ctx, cancel := context.WithDeadline(r.Context(), grant.ExpiresAt)
		defer cancel()
		stop := context.AfterFunc(grant.Context, cancel)
		defer stop()
		next(w, r.WithContext(ctx), grant)
	}
}

func (s *Server) extensionModel(ctx context.Context) (persistence.ActiveModelTarget, string, error) {
	if s.settings == nil {
		return persistence.ActiveModelTarget{}, "", errors.New("workspace settings are unavailable")
	}
	settings, err := s.settings.GetSettings(ctx)
	if err != nil {
		return persistence.ActiveModelTarget{}, "", err
	}
	if len(settings.ActiveModelSet) == 1 {
		target := settings.ActiveModelSet[0]
		if target.ProviderID == localmodels.ProviderID && localmodels.IsChatModel(target.ModelID) {
			model, err := localmodels.Lookup(target.ModelID)
			return target, model.Name, err
		}
	}
	return persistence.ActiveModelTarget{}, "", chat.ErrLocalOnly
}

func (s *Server) extensionStatus(w http.ResponseWriter, r *http.Request, _ localsecurity.ExtensionGrant) {
	target, name, err := s.extensionModel(r.Context())
	if err != nil && !errors.Is(err, chat.ErrLocalOnly) {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "Cove could not read the selected model.")
		return
	}
	models, err := s.extensionModelOptions()
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "local_models_unavailable", "Cove could not read the installed chat models.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"model": name, "defaultModelId": target.ModelID, "models": models, "transcribers": s.extensionTranscribers(),
	})
}

type extensionTurn struct {
	ID     string                           `json:"id"`
	State  persistence.GenerationBatchState `json:"state"`
	Answer string                           `json:"answer,omitempty"`
	Error  string                           `json:"error,omitempty"`
}

type extensionModelOption struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Vision bool   `json:"vision,omitempty"`
}

func (s *Server) extensionModelOptions() ([]extensionModelOption, error) {
	service, ok := s.chat.(interface {
		LocalModels() ([]localmodels.Status, error)
	})
	if !ok {
		return nil, errors.New("local models are unavailable")
	}
	models, err := service.LocalModels()
	if err != nil {
		return nil, err
	}
	options := []extensionModelOption{}
	for _, model := range models {
		if model.State == "installed" && model.RuntimeReady && localmodels.IsChatModel(model.ID) {
			options = append(options, extensionModelOption{ID: model.ID, Name: model.Name, Vision: model.ID == localmodels.InternVLID || model.ID == localmodels.SmolVLMID})
		}
	}
	return options, nil
}

func (s *Server) extensionSubmit(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	var input struct {
		PNG       []byte `json:"png,omitempty"`
		Body      string `json:"body"`
		RequestID string `json:"client_request_id"`
		ModelID   string `json:"model_id"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 6<<20)
	if decodeJSON(r, &input) != nil {
		writeError(w, http.StatusBadRequest, "invalid_prompt", "The prompt is invalid or too long.")
		return
	}
	requestID, err := uuid.Parse(input.RequestID)
	body := strings.TrimSpace(input.Body)
	if err != nil || body == "" || utf8.RuneCountInString(body) > extensionMaxPrompt {
		writeError(w, http.StatusBadRequest, "invalid_prompt", "Enter a prompt of up to 12,000 characters.")
		return
	}
	scopedID := grant.ConversationID + "/" + requestID.String()
	if batch, err := s.chat.GetGenerationBatchByClientRequestID(r.Context(), scopedID); err == nil {
		if !extensionOwnsBatch(grant, batch) {
			writeError(w, http.StatusNotFound, "not_found", "This Chrome turn is unavailable.")
			return
		}
		writeJSON(w, http.StatusCreated, extensionTurn{ID: batch.ID, State: batch.State})
		return
	} else if !errors.Is(err, sql.ErrNoRows) {
		writeGenerationError(w, err)
		return
	}
	target := persistence.ActiveModelTarget{ProviderID: localmodels.ProviderID, ModelID: input.ModelID}
	if input.ModelID == "" {
		var modelErr error
		target, _, modelErr = s.extensionModel(r.Context())
		if errors.Is(modelErr, chat.ErrLocalOnly) {
			writeError(w, http.StatusConflict, "local_model_required", "Choose an installed Cove chat model before sending.")
			return
		}
		if modelErr != nil {
			writeError(w, http.StatusServiceUnavailable, "unavailable", "Cove could not read the selected model.")
			return
		}
	} else {
		models, modelErr := s.extensionModelOptions()
		if modelErr != nil {
			writeError(w, http.StatusServiceUnavailable, "local_models_unavailable", "Cove could not read the installed chat models.")
			return
		}
		if !slices.ContainsFunc(models, func(option extensionModelOption) bool { return option.ID == input.ModelID }) {
			writeError(w, http.StatusConflict, "local_model_required", "Choose a chat model currently installed in Cove.")
			return
		}
	}
	var images []documents.Input
	if len(input.PNG) > 0 {
		if target.ModelID != localmodels.InternVLID && target.ModelID != localmodels.SmolVLMID {
			writeError(w, 400, "vision_required", "Choose an installed vision model or use OCR text only.")
			return
		}
		images = []documents.Input{{Name: "Chrome.png", Data: input.PNG}}
	}
	started, err := s.chat.StartGenerationBatch(r.Context(), chat.SendInput{
		ConversationID:          grant.ConversationID,
		ClientRequestID:         scopedID,
		Body:                    body,
		LocalOnly:               true,
		Attachments:             images,
		ContinueAfterUnanswered: true,
		LocalModelID:            input.ModelID,
		ExpectedTargets:         []chat.ExpectedGenerationTarget{{ProviderID: target.ProviderID, ModelID: target.ModelID}},
	})
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusConflict, "conversation_removed", "The Chrome conversation is unavailable. Pair again in Cove to create a new one.")
		return
	}
	if err != nil {
		writeGenerationError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, extensionTurn{ID: started.Batch.ID, State: started.Batch.State})
}

func (s *Server) extensionBatch(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) (persistence.GenerationBatch, bool) {
	batch, err := s.chat.GetGenerationBatch(r.Context(), r.PathValue("id"))
	if errors.Is(err, sql.ErrNoRows) || err == nil && !extensionOwnsBatch(grant, batch) {
		writeError(w, http.StatusNotFound, "not_found", "This Chrome turn is unavailable.")
		return persistence.GenerationBatch{}, false
	}
	if err != nil {
		writeGenerationError(w, err)
		return persistence.GenerationBatch{}, false
	}
	return batch, true
}

func extensionOwnsBatch(grant localsecurity.ExtensionGrant, batch persistence.GenerationBatch) bool {
	return batch.ConversationID == grant.ConversationID && batch.LocalOnly &&
		strings.HasPrefix(batch.ClientRequestID, grant.ConversationID+"/")
}

func (s *Server) extensionRead(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	batch, ok := s.extensionBatch(w, r, grant)
	if !ok {
		return
	}
	turn := extensionTurn{ID: batch.ID, State: batch.State}
	if len(batch.Targets) > 0 {
		turn.Error = batch.Targets[0].Generation.ErrorMessage
	}
	if batch.SelectedAnswer != nil {
		view, err := s.chat.ReadConversation(r.Context(), grant.ConversationID)
		if err != nil {
			writeGenerationError(w, err)
			return
		}
		for _, message := range view.Messages {
			if message.ID == batch.SelectedAnswer.AssistantMessageID {
				turn.Answer = message.Body
				break
			}
		}
	}
	writeJSON(w, http.StatusOK, turn)
}

func (s *Server) extensionEvents(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	if _, ok := s.extensionBatch(w, r, grant); ok {
		s.generationBatchEvents(w, r)
	}
}

func (s *Server) extensionCancel(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	batch, ok := s.extensionBatch(w, r, grant)
	if !ok {
		return
	}
	batch, err := s.chat.CancelGenerationBatch(r.Context(), batch.ID)
	if err != nil {
		writeGenerationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, extensionTurn{ID: batch.ID, State: batch.State})
}
