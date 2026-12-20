package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestAttachmentEndpointsRequireSessionAndPreviewRequiresCSRF(t *testing.T) {
	server := NewServer(Config{LaunchToken: "launch-token", Chat: &fakeChat{}})
	token, csrf := launchBrowserSession(t, server)
	data, err := json.Marshal(documents.Input{Name: "notes.md", Data: []byte("Synthetic source")})
	if err != nil {
		t.Fatal(err)
	}
	for _, scenario := range []struct {
		cookie bool
		csrf   bool
		status int
	}{{false, false, 401}, {true, false, 403}, {true, true, 200}} {
		request := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:47123/api/attachments/preview", bytes.NewReader(data))
		request.Host = "127.0.0.1:47123"
		request.Header.Set("Origin", "http://127.0.0.1:47123")
		request.Header.Set("Content-Type", "application/json")
		if scenario.cookie {
			request.Header.Set("X-Cove-Session-Token", token)
		}
		if scenario.csrf {
			request.Header.Set("X-Cove-CSRF-Token", csrf)
		}
		response := httptest.NewRecorder()
		server.Handler().ServeHTTP(response, request)
		if response.Code != scenario.status {
			t.Fatalf("preview status = %d, expected %d", response.Code, scenario.status)
		}
		if response.Code == 200 {
			var snapshot documents.Snapshot
			if err := json.Unmarshal(response.Body.Bytes(), &snapshot); err != nil || len(snapshot.Sections) != 1 {
				t.Fatal("missing preview text")
			}
			if strings.Contains(response.Body.String(), `"data"`) {
				t.Fatal("preview returned original binary data")
			}
		}
	}
	for _, route := range []string{"/api/generation-batches/batch/attachments/source", "/api/conversations/chat/context-preview"} {
		method := http.MethodGet
		if strings.Contains(route, "context-preview") {
			method = http.MethodPost
		}
		request := httptest.NewRequest(method, "http://127.0.0.1:47123"+route, strings.NewReader(`{"body":"Preview"}`))
		request.Header.Set("Origin", "http://127.0.0.1:47123")
		response := httptest.NewRecorder()
		server.Handler().ServeHTTP(response, request)
		if response.Code != 401 && response.Code != 403 {
			t.Fatalf("unprotected attachment route: %d", response.Code)
		}
	}
}

func TestOriginalDownloadIsLocalAttachmentAndDisappearsWithHistory(t *testing.T) {
	ctx := context.Background()
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "download.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	conversation, err := store.CreateConversation(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	source, err := documents.Parse(ctx, documents.Input{Name: "notes.md", Data: []byte("Synthetic original")})
	if err != nil {
		t.Fatal(err)
	}
	batch, err := store.BeginGenerationBatch(ctx, persistence.BeginGenerationBatchInput{ConversationID: conversation.ID, ClientRequestID: "source", Body: "Read", InputContent: documents.Prompt("Read", []documents.Prepared{source}), Attachments: []documents.Prepared{source}, Targets: []persistence.GenerationTargetInput{{ProviderID: "test", ModelID: "test", Snapshot: persistence.ProviderSnapshot{ProviderID: "test", ModelID: "test"}}}})
	if err != nil {
		t.Fatal(err)
	}
	server := NewServer(Config{LaunchToken: "launch-token", Chat: historyFakeChat(store)})
	token, _ := launchBrowserSession(t, server)
	batchURL := "http://127.0.0.1:47123/api/generation-batches/" + batch.ID
	requestView := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:47123/api/conversations/"+conversation.ID, nil)
	requestView.Header.Set("X-Cove-Session-Token", token)
	saved := httptest.NewRecorder()
	server.Handler().ServeHTTP(saved, requestView)
	var view conversationViewEnvelope
	if saved.Code != 200 || json.Unmarshal(saved.Body.Bytes(), &view) != nil || len(view.GenerationBatches) != 1 {
		t.Fatal("conversation read did not return the saved batch")
	}
	snapshot := view.GenerationBatches[0]
	if snapshot.SubmittedPrompt != "Read" || snapshot.InputContent != documents.Prompt("Read", []documents.Prepared{source}) {
		t.Fatal("batch did not distinguish the submitted prompt from its provider-formatted attachment input")
	}
	route := batchURL + "/attachments/" + source.ID
	read := func(url, session string, status int) string {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, url, nil)
		if session != "" {
			req.Header.Set("X-Cove-Session-Token", session)
		}
		response := httptest.NewRecorder()
		server.Handler().ServeHTTP(response, req)
		if response.Code != status || (status == 200 && strings.HasSuffix(url, "/snapshot") && response.Header().Get("Cache-Control") != "no-store") {
			t.Fatalf("read %s: %d", url, response.Code)
		}
		return response.Body.String()
	}
	read(route+"/snapshot", "", 401)
	read(route+"missing/snapshot", token, 404)
	read(strings.Replace(route, batch.ID, "other", 1)+"/snapshot", token, 404)
	page := requestView.URL.String() + "?turns=40&compact=1"
	if !strings.Contains(read(page, token, 200), "Synthetic original") {
		t.Fatal("active recovery lost its full input")
	}
	if err := store.CompleteGeneration(ctx, persistence.CompleteGenerationInput{GenerationID: batch.Targets[0].Generation.ID, Body: "Done"}); err != nil {
		t.Fatal(err)
	}
	compact := read(page, token, 200)
	if strings.Contains(compact, "Synthetic original") || strings.Contains(compact, "input_content") || !strings.Contains(compact, `"deferred":true`) || !strings.Contains(compact, `"section_ranges":[["L1","L1"]]`) {
		t.Fatal("compact page did not isolate the source")
	}
	if !strings.Contains(read(route+"/snapshot", token, 200), "Synthetic original") || !strings.Contains(read(requestView.URL.String(), token, 200), "Synthetic original") {
		t.Fatal("explicit source read or export lost text")
	}
	for _, deleted := range []bool{false, true} {
		if deleted {
			if err := store.DeleteConversation(ctx, conversation.ID); err != nil {
				t.Fatal(err)
			}
		}
		request := httptest.NewRequest(http.MethodGet, route, nil)
		request.Header.Set("X-Cove-Session-Token", token)
		response := httptest.NewRecorder()
		server.Handler().ServeHTTP(response, request)
		if deleted {
			if response.Code != 404 {
				t.Fatal("deleted source is still downloadable")
			}
			read(route+"/snapshot", token, 404)
			continue
		}
		if response.Code != 200 || response.Body.String() != "Synthetic original" || !strings.HasPrefix(response.Header().Get("Content-Disposition"), "attachment;") || response.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("original download did not preserve bytes and attachment headers")
		}
	}
}

func TestWebSourcePreparationAndReleaseRequireSessionAndCSRF(t *testing.T) {
	server := NewServer(Config{LaunchToken: "launch-token", Chat: &fakeChat{}})
	token, csrf := launchBrowserSession(t, server)
	for _, route := range []struct {
		method, path string
		success      int
	}{
		{http.MethodPost, "/api/web-sources/prepare", http.StatusOK},
		{http.MethodDelete, "/api/web-sources/preview-token", http.StatusNoContent},
	} {
		for _, authorized := range []bool{false, true} {
			request := httptest.NewRequest(route.method, "http://127.0.0.1:47123"+route.path, strings.NewReader(`{"url":"https://fixture.example/article"}`))
			request.Header.Set("Origin", "http://127.0.0.1:47123")
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("X-Cove-Session-Token", token)
			if authorized {
				request.Header.Set("X-Cove-CSRF-Token", csrf)
			}
			response := httptest.NewRecorder()
			server.Handler().ServeHTTP(response, request)
			expected := http.StatusForbidden
			if authorized {
				expected = route.success
			}
			if response.Code != expected {
				t.Fatalf("%s status = %d, expected %d", route.path, response.Code, expected)
			}
		}
	}
}
