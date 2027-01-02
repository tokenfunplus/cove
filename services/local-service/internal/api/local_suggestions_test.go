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

	intent "github.com/tokenfunplus/cove-intent"
	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/downloadnetwork"
	"github.com/tokenfunplus/cove/services/local-service/internal/intentupdate"
	"github.com/tokenfunplus/cove/services/local-service/internal/library"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type suggestionBrowser struct {
	t           *testing.T
	store       *persistence.SQLiteStore
	server      *Server
	token, csrf string
}

func newSuggestionBrowser(t *testing.T) suggestionBrowser {
	t.Helper()
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "suggestions.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	service := chat.NewServiceWithSettings(store, nil, nil, store)
	server := NewServer(Config{Library: library.New(store, service), LaunchToken: "launch-token", Chat: service})
	token, csrf := launchBrowserSession(t, server)
	return suggestionBrowser{t, store, server, token, csrf}
}

func (b suggestionBrowser) post(action string, input any, want int, result any) []byte {
	b.t.Helper()
	path := action
	if !strings.HasPrefix(path, "/") {
		path = "/api/local-suggestions/" + action
	}
	data, raw := input.(string)
	if !raw {
		payload, err := json.Marshal(input)
		if err != nil {
			b.t.Fatal(err)
		}
		data = string(payload)
	}
	const origin = "http://127.0.0.1:47123"
	r := httptest.NewRequest(http.MethodPost, origin+path, strings.NewReader(data))
	r.Header.Set("Origin", origin)
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("X-Cove-Session-Token", b.token)
	r.Header.Set("X-Cove-CSRF-Token", b.csrf)
	w := httptest.NewRecorder()
	b.server.Handler().ServeHTTP(w, r)
	if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
		b.t.Fatalf("%s returned %d with Cache-Control %q, want %d and no-store", action, w.Code, w.Header().Get("Cache-Control"), want)
	}
	if result != nil {
		if err := json.Unmarshal(w.Body.Bytes(), result); err != nil {
			b.t.Fatal(err)
		}
	}
	return w.Body.Bytes()
}

func TestLocalSuggestionsSessionCSRFAndValidation(t *testing.T) {
	b := newSuggestionBrowser(t)
	var warm struct{ Ready bool }
	b.post("prepare-model", `{"model_id":"unavailable"}`, 200, &warm)
	if warm.Ready {
		t.Fatal("unknown model reported ready")
	}
	anonymous, noProof := b, b
	anonymous.token, anonymous.csrf, noProof.csrf = "", "", ""
	for _, action := range []string{"inline", "inspect", "save", "prepare", "delete", "correct", "reset", "skills", "save-skill", "delete-skill", "recall", "transform", "prepare-model", "intent-status", "intent-install", "intent-update", "intent-remove"} {
		anonymous.post(action, "{}", 401, nil)
		noProof.post(action, "{}", 403, nil)
	}
	for _, invalid := range []struct{ action, input string }{
		{"inline", `{"query":"private fixture","automatic":"true"}`},
		{"inspect", `{"query":"x"} {}`},
		{"inspect", `{"query":"` + strings.Repeat("x", 513) + `"}`},
		{"inspect", strings.Repeat(" ", 16<<10) + "{}"},
		{"save", `{"memory":{"scope":"global","text":"private fixture","unknown":true}}`},
		{"save", `{"memory":{"scope":"conversation","text":"private fixture"}}`},
		{"correct", `{"text":"private fixture","kinds":["other"]}`},
		{"correct", `{"text":"private fixture"}`},
		{"reset", "null"},
		{"reset", "{}"},
		{"reset", `{"confirmed":false}`},
	} {
		var envelope ErrorEnvelope
		body := b.post(invalid.action, invalid.input, 400, &envelope)
		if envelope.Error.Code != "validation" || bytes.Contains(body, []byte("private fixture")) {
			t.Fatal("invalid request leaked input or lacked a validation error")
		}
	}
	b.post("unknown", "{}", 404, nil)
}

type inlineTestApps struct{}

func (inlineTestApps) SuggestionApps(context.Context) []intent.Candidate {
	return []intent.Candidate{{
		Kind: intent.App, ID: "ledger", Name: "Travel log",
		Description: "Review receipts and track spending by category.", Actions: []string{"receipt.add"}, Examples: []string{"Travel journal"},
	}}
}

func TestLocalSuggestionsInlineResponseLimitsMemoryAndAppDetails(t *testing.T) {
	b := newSuggestionBrowser(t)
	b.server.chat.(*chat.Service).SetIntentModel(intent.Bundled())
	b.server.chat.(*chat.Service).SetSuggestionApps(inlineTestApps{})
	var entry persistence.Memory
	b.post("save", `{"memory":{"scope":"global","text":"\u6253\u8f66\u8d39\u5f52\u5165\u4ea4\u901a\u7c7b"}}`, 200, &entry)
	const query = "\u8bc6\u522b\u8fd9\u5f20\u6253\u8f66\u5c0f\u7968\u7684\u91d1\u989d\uff0c\u6309\u6211\u5e38\u7528\u7684\u5206\u7c7b\u8bb0\u8d26\u3002"
	var result chat.InlineSuggestions
	raw := b.post("inline", map[string]any{"query": query, "automatic": true}, 200, &result)
	if result.MemoryCount != 1 || len(result.Matches) != 2 || result.Proposals == nil || len(result.Proposals) != 0 {
		t.Fatal("expected an app, a skill and an anonymous memory count")
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw, &fields); err != nil || len(fields) != 3 || fields["memory_count"] == nil {
		t.Fatal("inline response included unexpected data")
	}
	var matches []map[string]string
	if err := json.Unmarshal(fields["matches"], &matches); err != nil {
		t.Fatal(err)
	}
	expected := map[string]string{"app": "ledger", "skill": "ocr"}
	for _, item := range matches {
		if len(item) != 3 || item["id"] == "" || item["id"] != expected[item["kind"]] || item["name"] == "" {
			t.Fatal("inline matches must contain only kind, ID and display name")
		}
		delete(expected, item["kind"])
	}
	for _, private := range []string{entry.ID, entry.Text, query, "Travel journal", "Review receipts", "receipt.add"} {
		if bytes.Contains(raw, []byte(private)) {
			t.Fatal("inline response exposed a private field")
		}
	}
}

func TestLocalSuggestionsInlineExtractionRequiresOptIn(t *testing.T) {
	b := newSuggestionBrowser(t)
	b.server.chat.(*chat.Service).SetIntentModel(intent.Bundled())
	const fact = "\u6211\u5e73\u65f6\u559c\u6b22\u7528 Go \u5199\u540e\u7aef\uff0cReact \u5199\u524d\u7aef"
	var result chat.InlineSuggestions
	b.post("inline", map[string]any{"query": fact}, 200, &result)
	if result.Proposals == nil || result.Matches == nil || len(result.Proposals)+len(result.Matches)+result.MemoryCount != 0 {
		t.Fatal("disabled suggestions returned data or missing collections")
	}
	b.post("inline", map[string]any{"query": fact + "\u3002", "extraction": true}, 200, &result)
	if len(result.Proposals) != 1 || result.Proposals[0] != fact || len(result.Matches) != 0 || result.MemoryCount != 0 {
		t.Fatal("extraction should return only the proposed fact")
	}
	if saved, err := b.store.ListMemories(t.Context(), ""); err != nil || len(saved) != 0 {
		t.Fatal("an inline proposal persisted without review", err)
	}
}

func TestLocalSuggestionsCorrectionAndReset(t *testing.T) {
	b := newSuggestionBrowser(t)
	b.server.chat.(*chat.Service).SetIntentModel(intent.Bundled())
	inspect := func(count int, matched bool) {
		t.Helper()
		var result chat.LocalSuggestions
		b.post("inspect", `{"query":"OCR this receipt","semantic":true}`, 200, &result)
		if result.CorrectionCount != count || result.SemanticUsed || result.SemanticAvailable || result.Matches == nil || result.Memories == nil {
			t.Fatal("unexpected correction count, local engine status or collection shape")
		}
		if matched && (len(result.Matches) != 1 || result.Matches[0].ID != "ocr") || !matched && len(result.Matches) != 0 {
			t.Fatal("correction did not change the suggestions as expected")
		}
	}
	inspect(0, true)
	b.post("correct", `{"text":"OCR this receipt","kinds":[]}`, 204, nil)
	inspect(1, false)
	b.post("correct", `{"text":"OCR this receipt","kinds":["skill"]}`, 204, nil)
	inspect(1, true)
	b.post("reset", "{}", 400, nil)
	inspect(1, true)
	b.post("reset", `{"confirmed":true}`, 204, nil)
	inspect(0, true)
}

func TestLocalSuggestionsRequireCurrentProject(t *testing.T) {
	b := newSuggestionBrowser(t)
	b.server.chat.(*chat.Service).SetIntentModel(intent.Bundled())
	ctx := t.Context()
	p, err := b.store.SaveProject(ctx, "", persistence.ProjectInput{Name: "Planning"})
	if err != nil {
		t.Fatal(err)
	}
	c, err := b.store.CreateProjectConversation(ctx, "", p.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	scope := map[string]any{"conversation_id": c.ID, "project_id": p.ID}
	scope["memory"] = persistence.Memory{Scope: "project", Text: "Private project note"}
	var entry persistence.Memory
	b.post("save", scope, 200, &entry)
	delete(scope, "memory")
	var result chat.LocalSuggestions
	b.post("inspect", scope, 200, &result)
	if len(result.Memories) != 1 || result.Memories[0] != entry {
		t.Fatal("project memory missing")
	}
	ref := map[string]any{"conversation_id": c.ID, "project_id": p.ID, "id": entry.ID, "revision": entry.Revision}
	var prepared chat.PreparedWebSource
	b.post("prepare", ref, 200, &prepared)
	preview := "/api/conversations/" + c.ID + "/context-preview"
	selected := map[string]any{"body": "Review", "web_source_tokens": []string{prepared.SourceToken}}
	b.post(preview, selected, 200, nil)
	if err := b.store.MoveConversation(ctx, c.ID, "", c.MembershipRevision); err != nil {
		t.Fatal(err)
	}
	b.post(preview, selected, 400, nil)
	for _, flag := range []string{"automatic", "extraction"} {
		b.post("inline", map[string]any{
			"conversation_id": c.ID, "project_id": p.ID, "query": "I prefer green tea.", flag: true,
		}, 409, nil)
	}
	for _, action := range []string{"inspect", "reset"} {
		if action == "reset" {
			scope["confirmed"] = true
		}
		var envelope ErrorEnvelope
		b.post(action, scope, 409, &envelope)
		if envelope.Error.Code != "memory_changed" {
			t.Fatal("stale scope did not trigger a refresh")
		}
	}
	delete(ref, "project_id")
	b.post("prepare", ref, 409, nil)
	b.post("delete", ref, 409, nil)
}

func TestLocalSuggestionsPrepareRequiresExplicitSelectionAndCurrentRevision(t *testing.T) {
	b := newSuggestionBrowser(t)
	b.server.chat.(*chat.Service).SetIntentModel(intent.Bundled())
	c, err := b.store.CreateConversation(t.Context(), "")
	if err != nil {
		t.Fatal(err)
	}
	var entry persistence.Memory
	b.post("save", `{"memory":{"scope":"global","text":"I drink coffee with oat milk."}}`, 200, &entry)
	if entry.ID == "" || entry.Revision != 1 {
		t.Fatal("missing saved memory identity")
	}
	var result chat.LocalSuggestions
	b.post("inspect", `{"query":"coffee?"}`, 200, &result)
	if len(result.Matches) != 1 || result.Matches[0].ID != entry.ID || len(result.Memories) != 1 || result.Memories[0] != entry {
		t.Fatal("unexpected saved memory match")
	}
	ref := map[string]any{"conversation_id": c.ID, "id": entry.ID, "revision": entry.Revision}
	var prepared chat.PreparedWebSource
	b.post("prepare", ref, 200, &prepared)
	memory := prepared.Snapshot.Memory
	if prepared.SourceToken == "" || memory == nil || memory.ID != entry.ID || memory.Revision != entry.Revision {
		t.Fatal("prepared source lacks a reviewed memory revision")
	}
	preview := "/api/conversations/" + c.ID + "/context-preview"
	plain := b.post(preview, `{"body":"What should I order?"}`, 200, nil)
	if bytes.Contains(plain, []byte(entry.Text)) {
		t.Fatal("preparing a memory silently added it to ordinary chat")
	}
	selected := map[string]any{"body": "What should I order?", "web_source_tokens": []string{prepared.SourceToken}}
	payload := b.post(preview, selected, 200, nil)
	if !bytes.Contains(payload, []byte(entry.Text)) || bytes.Contains(payload, []byte(entry.ID)) {
		t.Fatal("selected memory must contribute only its text to the provider prompt")
	}
	other := b
	b.server.security.RegisterLaunchToken("launch-token")
	other.token, other.csrf = launchBrowserSession(t, b.server)
	other.post(preview, selected, 400, nil)
	entry.Text = "Updated preference"
	var updated persistence.Memory
	b.post("save", map[string]any{"memory": entry}, 200, &updated)
	if updated.Revision != 2 || updated.ID != entry.ID || updated.Text != entry.Text {
		t.Fatal("memory revision did not advance")
	}
	b.post(preview, selected, 400, nil)
	b.post("prepare", ref, 409, nil)
	b.post("delete", ref, 409, nil)
	ref["revision"] = updated.Revision
	b.post("delete", ref, 204, nil)
	b.post("inspect", "{}", 200, &result)
	if len(result.Memories) != 0 || len(result.Matches) != 0 {
		t.Fatal("deleted memory still appears")
	}
}

func TestStudioAndSuggestionsShareMemoryAndInvalidatePreparedSources(t *testing.T) {
	b := newSuggestionBrowser(t)
	b.server.chat.(*chat.Service).SetIntentModel(intent.Bundled())
	service := b.server.library
	ctx := t.Context()
	c, err := b.store.CreateConversation(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	item, err := service.SaveLibraryItem(ctx, persistence.LibraryItem{Kind: "memory", Title: "Drink", Body: "Coffee with milk"})
	if err != nil {
		t.Fatal(err)
	}
	var result chat.LocalSuggestions
	b.post("inspect", `{"query":"coffee"}`, 200, &result)
	if len(result.Memories) != 1 || result.Memories[0].ID != item.ID || len(result.Matches) != 1 {
		t.Fatal("missing Studio memory")
	}
	entry := result.Memories[0]
	entry.Text = "Coffee with oat milk"
	var saved persistence.Memory
	b.post("save", map[string]any{"memory": entry}, 200, &saved)
	items, err := service.Library(ctx, "", "memory")
	if err != nil || len(items) != 1 || items[0].Title != "Drink" || items[0].Body != entry.Text || items[0].Revision != 2 {
		t.Fatal("divergent library memory", err)
	}
	ref := map[string]any{"conversation_id": c.ID, "id": saved.ID, "revision": saved.Revision}
	var prepared chat.PreparedWebSource
	b.post("prepare", ref, 200, &prepared)
	items[0].Paused = true
	paused, err := service.SaveLibraryItem(ctx, items[0])
	if err != nil {
		t.Fatal(err)
	}
	b.post("/api/conversations/"+c.ID+"/context-preview", map[string]any{"body": "Order", "web_source_tokens": []string{prepared.SourceToken}}, 400, nil)
	b.post("prepare", ref, 409, nil)
	b.post("inspect", `{"query":"coffee"}`, 200, &result)
	if len(result.Memories) != 0 || len(result.Matches) != 0 {
		t.Fatal("paused memory still offered")
	}
	paused.Paused = false
	if _, err = service.SaveLibraryItem(ctx, paused); err != nil {
		t.Fatal(err)
	}
	b.post("prepare", ref, 409, nil)
	b.post("inspect", `{"query":"coffee"}`, 200, &result)
	if len(result.Memories) != 1 || result.Memories[0].Revision != 4 {
		t.Fatal("resume did not update revision")
	}
}

func TestIntentUpdateRequiresConfirmation(t *testing.T) {
	b := newSuggestionBrowser(t)
	b.post("intent-status", "{}", 503, nil)
	root := t.TempDir()
	network := downloadnetwork.New(persistence.DownloadNetworkFile{Root: root}, nil)
	b.server.intentUpdates = intentupdate.New(persistence.IntentModelFile{Root: root}, network, b.server.chat.(*chat.Service).SetIntentModel)
	var status intentupdate.Status
	b.post("intent-status", "{}", 200, &status)
	if status.Installed || status.Revision != 0 {
		t.Fatal("unexpected model", status)
	}
	b.post("intent-install", "{}", 400, nil)
	b.post("intent-update", `{"confirmed":true}`, 409, nil)
	b.post("intent-update", `{"confirmed":false}`, 400, nil)
	b.post("intent-update", `{"confirmed":true,"url":"https://example.org"}`, 400, nil)
	b.post("intent-remove", "{}", 400, nil)
	b.post("intent-remove", `{"confirmed":true}`, 200, &status)
}
