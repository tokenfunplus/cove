package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net"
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
	t.Run("unpacked", func(t *testing.T) {
		testChromeExtensionAccess(t, extensionOrigin)
	})
	t.Run("web store", func(t *testing.T) {
		testChromeExtensionAccess(t, storeExtensionOrigin)
	})
}

func testChromeExtensionAccess(t *testing.T, extensionOrigin string) {
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	service := &extensionChatFixture{Chat: chat.NewService(store, nil, nil)}
	server := NewServer(Config{LaunchToken: "launch-token", Store: store, Chat: service})
	browserToken, csrf := launchBrowserSession(t, server)
	handler := server.Handler()

	serve := func(request *http.Request, want int) *httptest.ResponseRecorder {
		t.Helper()
		addr := &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 47123}
		request = request.WithContext(context.WithValue(request.Context(), http.LocalAddrContextKey, addr))
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != want {
			t.Fatalf("%s %s returned %d, want %d: %s", request.Method, request.URL.Path, response.Code, want, response.Body)
		}
		return response
	}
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
		return serve(request, want)
	}

	browserOrigin := "http://127.0.0.1:47123"
	pairingRoute := "/api/chrome-extension"
	call("POST", pairingRoute, browserOrigin, browserToken, "", "", http.StatusForbidden)
	wrongPort := httptest.NewRequest("POST", "http://127.0.0.1:47124"+pairingRoute, nil)
	wrongPort.Header.Set("Origin", "http://127.0.0.1:47124")
	wrongPort.Header.Set("X-Cove-Session-Token", browserToken)
	wrongPort.Header.Set("X-Cove-CSRF-Token", csrf)
	serve(wrongPort, http.StatusBadRequest)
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
	call("POST", extensionPrefix+"pair", "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "", "", payload, http.StatusForbidden)
	call("POST", extensionPrefix+"pair", "", "", "", payload, http.StatusForbidden)
	paired := call("POST", extensionPrefix+"pair", extensionOrigin, "", "", payload, http.StatusCreated)
	var grant struct{ Token string }
	if err := json.Unmarshal(paired.Body.Bytes(), &grant); err != nil {
		t.Fatal(err)
	}
	call("POST", extensionPrefix+"pair", extensionOrigin, "", "", payload, http.StatusUnauthorized)
	call("GET", extensionPrefix+"status", extensionOrigin, browserToken, "", "", http.StatusUnauthorized)
	call("GET", extensionPrefix+"apps", extensionOrigin, browserToken, "", "", http.StatusUnauthorized)
	call("GET", extensionPrefix+"status", "", grant.Token, "", "", http.StatusForbidden)
	call("GET", extensionPrefix+"status", "https://example.invalid", grant.Token, "", "", http.StatusForbidden)
	read := httptest.NewRequest("GET", browserOrigin+extensionPrefix+"status", nil)
	read.Header.Set("Authorization", "Bearer "+grant.Token)
	read.Header.Set("Sec-Fetch-Mode", "cors")
	read.Header.Set("Sec-Fetch-Dest", "empty")
	read.Header.Set("Sec-Fetch-Site", "same-origin")
	serve(read, http.StatusForbidden)
	read.Header.Set("Sec-Fetch-Site", "none")
	serve(read, http.StatusOK)
	call("GET", extensionPrefix+"apps", extensionOrigin, grant.Token, "", "", http.StatusServiceUnavailable)
	call("GET", "/api/conversations", "", grant.Token, "", "", http.StatusUnauthorized)

	ctx := context.Background()
	input := `{"client_request_id":"2a104aaa-0d50-42dc-893f-17ec65951870","body":"Summarize this.","web_search_enabled":true}`
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", input, http.StatusConflict)
	options := call("GET", extensionPrefix+"status", extensionOrigin, grant.Token, "", "", http.StatusOK)
	if strings.Contains(options.Body.String(), localmodels.EmbeddingID) || !strings.Contains(options.Body.String(), localmodels.Gemma3ID) {
		t.Fatal("The picker should list installed chat models only")
	}
	selected := `{"client_request_id":"47d6ee74-6880-4d1f-9f0a-1ce40101bc8e","body":"Summarize this.","model_id":"gemma3-1b-chat"}`
	service.modelErr = errors.New("unavailable inventory")
	call("GET", extensionPrefix+"status", extensionOrigin, grant.Token, "", "", http.StatusServiceUnavailable)
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", selected, http.StatusServiceUnavailable)
	service.modelErr = nil
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", selected, http.StatusCreated)
	if service.input.LocalModelID != localmodels.Gemma3ID || !service.input.LocalOnly {
		t.Fatal("The picker should submit its own on-device model choice")
	}
	service.modelErr = errors.New("inventory changed after admission")
	replay := call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", selected, http.StatusCreated)
	if !strings.Contains(replay.Body.String(), `"id":"chrome"`) || service.starts != 1 {
		t.Fatal("A retry should return the saved turn without starting inference again")
	}
	service.modelErr = nil
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "",
		`{"client_request_id":"73b8421e-6aa9-4925-89bc-f78a7ab3729d","body":"Summarize this.","model_id":"`+localmodels.Qwen15BID+`"}`, http.StatusConflict)
	settings, err := store.GetSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	settings.ActiveModelSet = []persistence.ActiveModelTarget{{ProviderID: localmodels.ProviderID, ModelID: localmodels.ChatID}}
	if err := store.UpdateSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", input, http.StatusCreated)
	expected := chat.ExpectedGenerationTarget{ProviderID: localmodels.ProviderID, ModelID: localmodels.ChatID}
	if service.input.Body != "Summarize this." || !service.input.LocalOnly || service.input.WebSearchEnabled || !service.input.ContinueAfterUnanswered ||
		len(service.input.ExpectedTargets) != 1 || service.input.ExpectedTargets[0] != expected {
		t.Fatal("The extension should submit against the reviewed local model only")
	}
	call("GET", extensionPrefix+"turns/other", extensionOrigin, grant.Token, "", "", http.StatusNotFound)
	call("GET", extensionPrefix+"turns/other/events", extensionOrigin, grant.Token, "", "", http.StatusNotFound)
	call("POST", extensionPrefix+"turns/other/cancel", extensionOrigin, grant.Token, "", "", http.StatusNotFound)
	if service.subscribedID != "" || service.cancelledID != "" {
		t.Fatal("An unrelated turn reached Chat's stream or cancellation")
	}
	call("GET", extensionPrefix+"turns/chrome", extensionOrigin, grant.Token, "", "", http.StatusOK)
	events := call("GET", extensionPrefix+"turns/chrome/events", extensionOrigin, grant.Token, "", "", http.StatusOK)
	if service.subscribedID != "chrome" || !strings.Contains(events.Body.String(), "event: delta") ||
		!strings.Contains(events.Body.String(), "Local answer") {
		t.Fatal("The extension should subscribe to the requested Chat event stream")
	}
	response := call("POST", extensionPrefix+"turns/chrome/cancel", extensionOrigin, grant.Token, "", "", http.StatusOK)
	var stopped extensionTurn
	if err := json.Unmarshal(response.Body.Bytes(), &stopped); err != nil {
		t.Fatal(err)
	}
	if service.cancelledID != "chrome" || stopped.ID != "chrome" || stopped.State != persistence.GenerationBatchStopped {
		t.Fatal("Cancellation should stop and return the requested Chrome turn")
	}
	response = call("GET", extensionPrefix+"turns/chrome", extensionOrigin, grant.Token, "", "", http.StatusOK)
	if !strings.Contains(response.Body.String(), `"state":"stopped"`) {
		t.Fatal("Reading a cancelled turn should report its stopped state")
	}
	call("DELETE", pairingRoute, browserOrigin, browserToken, csrf, "", http.StatusNoContent)
	call("GET", extensionPrefix+"status", extensionOrigin, grant.Token, "", "", http.StatusUnauthorized)
}

type extensionChatFixture struct {
	chat.Chat
	input        chat.SendInput
	starts       int
	modelErr     error
	subscribedID string
	cancelledID  string
}

func (fixture *extensionChatFixture) LocalModels() ([]localmodels.Status, error) {
	if fixture.modelErr != nil {
		return nil, fixture.modelErr
	}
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
	fixture.starts++
	batch, err := fixture.GetGenerationBatch(context.Background(), "chrome")
	return chat.GenerationBatchStart{Batch: batch}, err
}

func (fixture *extensionChatFixture) GetGenerationBatchByClientRequestID(ctx context.Context, id string) (persistence.GenerationBatch, error) {
	if id != fixture.input.ClientRequestID {
		return persistence.GenerationBatch{}, sql.ErrNoRows
	}
	return fixture.GetGenerationBatch(ctx, "chrome")
}

func (fixture *extensionChatFixture) GetGenerationBatch(_ context.Context, id string) (persistence.GenerationBatch, error) {
	batch := persistence.GenerationBatch{
		ID: id, ConversationID: fixture.input.ConversationID, ClientRequestID: fixture.input.ClientRequestID,
		LocalOnly: true, State: persistence.GenerationBatchStreaming,
	}
	if id != "chrome" {
		batch.ConversationID = "unrelated"
	}
	if fixture.cancelledID == id {
		batch.State = persistence.GenerationBatchStopped
	}
	return batch, nil
}

func (fixture *extensionChatFixture) SubscribeGenerationBatch(_ context.Context, id, _ string) (<-chan chat.GenerationEvent, error) {
	fixture.subscribedID = id
	events := make(chan chat.GenerationEvent, 1)
	events <- chat.GenerationEvent{EventID: "1", Type: chat.EventDelta, Delta: "Local answer"}
	close(events)
	return events, nil
}

func (fixture *extensionChatFixture) CancelGenerationBatch(ctx context.Context, id string) (persistence.GenerationBatch, error) {
	fixture.cancelledID = id
	return fixture.GetGenerationBatch(ctx, id)
}
