package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestChromeExtensionAccess(t *testing.T) {
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	service := &extensionChatFixture{Chat: chat.NewService(store, nil, nil)}
	server := NewServer(Config{LaunchToken: "launch-token", Store: store, Chat: service})
	browserToken, csrf := launchBrowserSession(t, server)
	handler := server.Handler()

	call := func(method, path, origin, token, proof, body string, want int) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(method, "http://127.0.0.1:47123"+path, strings.NewReader(body))
		if origin != "" {
			request.Header.Set("Origin", origin)
		}
		if strings.HasPrefix(path, extensionPrefix) {
			request.Header.Set("Authorization", "Bearer "+token)
		} else {
			request.Header.Set("X-Cove-Session-Token", token)
			request.Header.Set("X-Cove-CSRF-Token", proof)
		}
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != want {
			t.Fatalf("%s %s returned %d, want %d: %s", method, path, response.Code, want, response.Body)
		}
		return response
	}

	browserOrigin := "http://127.0.0.1:47123"
	pairingRoute := "/api/chrome-extension"
	call("POST", pairingRoute, browserOrigin, browserToken, "", "", http.StatusForbidden)
	codeResponse := call("POST", pairingRoute, browserOrigin, browserToken, csrf, "", http.StatusCreated)
	var code struct{ Code string }
	if err := json.Unmarshal(codeResponse.Body.Bytes(), &code); err != nil {
		t.Fatal(err)
	}
	port, value, ok := strings.Cut(code.Code, ".")
	if !ok || port != "47123" || len(value) != 43 {
		t.Fatal("The pairing code should include the bound port")
	}
	payload := `{"code":"` + value + `"}`
	call("POST", extensionPrefix+"pair", "https://example.invalid", "", "", payload, http.StatusForbidden)
	call("POST", extensionPrefix+"pair", "", "", "", payload, http.StatusForbidden)
	paired := call("POST", extensionPrefix+"pair", extensionOrigin, "", "", payload, http.StatusCreated)
	var grant struct{ Token string }
	if err := json.Unmarshal(paired.Body.Bytes(), &grant); err != nil {
		t.Fatal(err)
	}
	call("POST", extensionPrefix+"pair", extensionOrigin, "", "", payload, http.StatusUnauthorized)
	call("GET", extensionPrefix+"status", "", browserToken, "", "", http.StatusUnauthorized)
	call("GET", extensionPrefix+"apps", "", browserToken, "", "", http.StatusUnauthorized)
	call("GET", extensionPrefix+"status", "", grant.Token, "", "", http.StatusOK)
	call("GET", extensionPrefix+"apps", "", grant.Token, "", "", http.StatusServiceUnavailable)
	call("GET", "/api/conversations", "", grant.Token, "", "", http.StatusUnauthorized)

	ctx := context.Background()
	input := `{"client_request_id":"2a104aaa-0d50-42dc-893f-17ec65951870","body":"Summarize this.","web_search_enabled":true}`
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", input, http.StatusConflict)
	options := call("GET", extensionPrefix+"status", "", grant.Token, "", "", http.StatusOK)
	if strings.Contains(options.Body.String(), localmodels.EmbeddingID) || !strings.Contains(options.Body.String(), localmodels.Gemma3ID) {
		t.Fatal("The picker should list installed chat models only")
	}
	selected := `{"client_request_id":"47d6ee74-6880-4d1f-9f0a-1ce40101bc8e","body":"Summarize this.","model_id":"gemma3-1b-chat"}`
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", selected, http.StatusCreated)
	if service.input.LocalModelID != localmodels.Gemma3ID || !service.input.LocalOnly {
		t.Fatal("The picker should submit its own on-device model choice")
	}
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "",
		strings.Replace(selected, localmodels.Gemma3ID, localmodels.Qwen15BID, 1), http.StatusConflict)
	settings, err := store.GetSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	settings.ActiveModelSet = []persistence.ActiveModelTarget{{ProviderID: localmodels.ProviderID, ModelID: localmodels.ChatID}}
	if err := store.UpdateSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", input, http.StatusCreated)
	if service.input.Body != "Summarize this." || !service.input.LocalOnly || service.input.WebSearchEnabled ||
		len(service.input.ExpectedTargets) != 1 || service.input.ExpectedTargets[0].ModelID != localmodels.ChatID {
		t.Fatal("The extension should submit against the reviewed local model only")
	}
	call("GET", extensionPrefix+"turns/other", "", grant.Token, "", "", http.StatusNotFound)
	call("GET", extensionPrefix+"turns/other/events", "", grant.Token, "", "", http.StatusNotFound)
	call("POST", extensionPrefix+"turns/other/cancel", extensionOrigin, grant.Token, "", "", http.StatusNotFound)
	call("GET", extensionPrefix+"turns/chrome", "", grant.Token, "", "", http.StatusOK)
	events := call("GET", extensionPrefix+"turns/chrome/events", "", grant.Token, "", "", http.StatusOK)
	if !strings.Contains(events.Body.String(), "event: delta") || !strings.Contains(events.Body.String(), "Local answer") {
		t.Fatal("The extension should receive the existing Chat event stream")
	}
	call("POST", extensionPrefix+"turns/chrome/cancel", extensionOrigin, grant.Token, "", "", http.StatusOK)
	call("DELETE", pairingRoute, browserOrigin, browserToken, csrf, "", http.StatusNoContent)
	call("GET", extensionPrefix+"status", "", grant.Token, "", "", http.StatusUnauthorized)
}

type extensionChatFixture struct {
	chat.Chat
	input chat.SendInput
}

func (fixture *extensionChatFixture) LocalModels() ([]localmodels.Status, error) {
	var options []localmodels.Status
	for _, id := range []string{localmodels.ChatID, localmodels.Gemma3ID, localmodels.EmbeddingID} {
		model, err := localmodels.Lookup(id)
		if err != nil {
			return nil, err
		}
		options = append(options, localmodels.Status{Model: model, State: "installed", RuntimeReady: true})
	}
	return options, nil
}

func (fixture *extensionChatFixture) StartGenerationBatch(_ context.Context, input chat.SendInput) (chat.GenerationBatchStart, error) {
	fixture.input = input
	batch, err := fixture.GetGenerationBatch(context.Background(), "chrome")
	return chat.GenerationBatchStart{Batch: batch}, err
}

func (fixture *extensionChatFixture) GetGenerationBatch(_ context.Context, id string) (persistence.GenerationBatch, error) {
	batch := persistence.GenerationBatch{
		ID: id, ConversationID: fixture.input.ConversationID, ClientRequestID: fixture.input.ClientRequestID,
		LocalOnly: true, State: persistence.GenerationBatchStreaming,
	}
	if id != "chrome" {
		batch.ConversationID = "unrelated"
	}
	return batch, nil
}

func (fixture *extensionChatFixture) SubscribeGenerationBatch(context.Context, string, string) (<-chan chat.GenerationEvent, error) {
	events := make(chan chat.GenerationEvent, 1)
	events <- chat.GenerationEvent{EventID: "1", Type: chat.EventDelta, Delta: "Local answer"}
	close(events)
	return events, nil
}

func (fixture *extensionChatFixture) CancelGenerationBatch(ctx context.Context, id string) (persistence.GenerationBatch, error) {
	return persistence.GenerationBatch{ID: id, State: persistence.GenerationBatchStopped}, nil
}
