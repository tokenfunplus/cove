package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/jsonschema-go/jsonschema"
	"github.com/tokenfunplus/cove/services/local-service/internal/apprefs"
	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
	"github.com/tokenfunplus/cove/services/local-service/internal/providerconfig"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

const contractDir = "../../../../packages/api-contract"

// Resolve cross-file references only from the checked-in schema set. Never
// fetch a URL from a schema, even when the reference is absolute.
func contractSchemas(t *testing.T) map[string]*jsonschema.Resolved {
	t.Helper()
	const base = "https://cove.local/schemas/"
	files, err := filepath.Glob(filepath.Join(contractDir, "schemas", "*.schema.json"))
	if err != nil || len(files) == 0 {
		t.Fatalf("find API schemas: %v", err)
	}
	schemas := map[string]*jsonschema.Schema{}
	for _, file := range files {
		raw, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		var schema jsonschema.Schema
		if err := json.Unmarshal(raw, &schema); err != nil {
			t.Fatalf("%s: %v", file, err)
		}
		schemas[base+filepath.Base(file)] = &schema
	}
	loader := func(uri *url.URL) (*jsonschema.Schema, error) {
		schema := schemas[uri.String()]
		if schema == nil {
			return nil, fmt.Errorf("unknown API schema %s", uri)
		}
		return schema, nil
	}
	resolved := map[string]*jsonschema.Resolved{}
	for uri, schema := range schemas {
		name := strings.TrimSuffix(strings.TrimPrefix(uri, base), ".schema.json")
		resolved[name], err = schema.Resolve(&jsonschema.ResolveOptions{BaseURI: uri, Loader: loader})
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	return resolved
}

func TestAPIContractFixtures(t *testing.T) {
	schemas := contractSchemas(t)
	for _, name := range []string{
		"error-envelope", "generation", "generation-batch", "generation-batch-event",
		"generation-context", "provider-profile", "settings", "speech-settings",
	} {
		t.Run(name, func(t *testing.T) {
			raw, err := os.ReadFile(filepath.Join(contractDir, "fixtures", name+".json"))
			if err != nil {
				t.Fatal(err)
			}
			validateContract(t, schemas, name, raw)
		})
	}
}

func validateContract(t *testing.T, schemas map[string]*jsonschema.Resolved, name string, raw []byte) {
	t.Helper()
	schema := schemas[name]
	if schema == nil {
		t.Fatalf("missing %s schema", name)
	}
	var wire any
	if err := json.Unmarshal(raw, &wire); err != nil {
		t.Fatalf("decode %s: %v", name, err)
	}
	if err := schema.Validate(wire); err != nil {
		t.Errorf("%s: %v", name, err)
	}
}

type contractProvider struct{ profile provider.Profile }

func (p contractProvider) Profile() provider.Profile        { return p.profile }
func (contractProvider) Metadata() []provider.ModelMetadata { return nil }

func TestAPIContractResponses(t *testing.T) {
	schemas := contractSchemas(t)
	validate := func(name string, raw []byte) {
		t.Helper()
		validateContract(t, schemas, name, raw)
	}
	ctx := t.Context()
	dir := t.TempDir()
	store, err := persistence.OpenSQLite(filepath.Join(dir, "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	manager := speech.New(dir, "", store)
	defer manager.Close()
	service := chat.NewService(store, nil, nil)
	service.SetSpeech(manager)
	providers := providerconfig.NewService(store, credentials.NewMemoryStore(), nil)
	server := NewServer(Config{Store: store, Chat: service, ProviderSetup: providers})

	get := func(handler http.HandlerFunc, path, id string) []byte {
		t.Helper()
		request := httptest.NewRequestWithContext(ctx, http.MethodGet, path, nil)
		request.SetPathValue("id", id)
		request.SetPathValue("project", id)
		writer := httptest.NewRecorder()
		handler(writer, request)
		if writer.Code != http.StatusOK {
			t.Fatalf("%s returned HTTP %d", path, writer.Code)
		}
		return writer.Body.Bytes()
	}
	settings := get(server.getSettings, "/api/settings", "")
	validate("settings", settings)
	var config struct {
		Revision string `json:"revision"`
	}
	if err := json.Unmarshal(settings, &config); err != nil || config.Revision == "" {
		t.Fatal("settings response has no revision")
	}
	var speechResponse struct {
		Settings json.RawMessage `json:"settings"`
	}
	if err := json.Unmarshal(get(server.speechCommand, "/api/speech/settings", ""), &speechResponse); err != nil {
		t.Fatal(err)
	}
	validate("speech-settings", speechResponse.Settings)
	failed := httptest.NewRecorder()
	server.getConversation(failed, httptest.NewRequest(http.MethodGet, "/api/conversations/id?turns=0", nil))
	if failed.Code != http.StatusBadRequest {
		t.Fatalf("invalid page returned HTTP %d", failed.Code)
	}
	validate("error-envelope", failed.Body.Bytes())

	profile, err := provider.NormalizeProfile(provider.Profile{
		ID: "cove-local", Kind: provider.KindLocal, Name: "Local", Endpoint: "http://127.0.0.1",
		Model: "vision", AuthMethod: provider.AuthBearer, Configured: true,
		LocalModel: &provider.ModelArtifact{Revision: "r1", RuntimeVersion: "1", SHA256: strings.Repeat("a", 64), ProjectorSHA256: strings.Repeat("b", 64)},
	})
	if err != nil {
		t.Fatal(err)
	}
	providers.SetLocalProvider(contractProvider{profile})
	validate("provider-profile", get(server.getProviderProfile, "/api/models/"+profile.ID, profile.ID))
	snapshot := persistence.ProviderSnapshot{
		ProviderID: profile.ID, ProviderKind: profile.Kind, ProviderName: profile.Name, ModelID: profile.Model,
		LocalModel: profile.LocalModel, RuntimeLocation: profile.RuntimeLocation, Destination: profile.Destination,
		TransportSecurity: profile.TransportSecurity, PrivacyNotice: profile.PrivacyNotice,
	}

	project, batch := contractBatch(t, store, snapshot)
	target := batch.Targets[0]
	validate("project", get(server.projects, "/api/projects/"+project.ID, project.ID))
	generation := get(server.getGeneration, "/api/generations/"+target.Generation.ID, target.Generation.ID)
	validate("generation", generation)
	var attempt generationEnvelope
	if err := json.Unmarshal(generation, &attempt); err != nil || attempt.Snapshot.LocalModel == nil ||
		attempt.Snapshot.LocalModel.ProjectorSHA256 != profile.LocalModel.ProjectorSHA256 || attempt.ConfigurationSnapshot.MiniApp == nil {
		t.Fatalf("missing local model or Mini App configuration: %v", err)
	}
	path := "/api/generation-batches/" + batch.ID
	validate("generation-batch", get(server.getGenerationBatch, path, batch.ID))
	validate("generation-context", get(server.getGenerationBatchContext, path+"/context", batch.ID))
	validate("project-generation-context", get(server.getGenerationBatchContext, path+"/context?format=project-v1", batch.ID))
	events := make(chan chat.GenerationEvent, 1)
	events <- chat.GenerationEvent{
		EventID: "1", Type: chat.EventStarted, BatchID: batch.ID, TargetID: target.ID,
		GenerationID: target.Generation.ID, Snapshot: &target.Generation.Snapshot,
	}
	close(events)
	stream := httptest.NewRecorder()
	server.writeGenerationEvents(stream, events)
	_, data, ok := strings.Cut(stream.Body.String(), "\ndata: ")
	if !ok {
		t.Fatal("missing event data")
	}
	validate("generation-batch-event", []byte(data))

	// Validate unmodified nested JSON so the test catches unknown fields
	// that decoding into Go response structs would discard.
	var view struct {
		Batches  []json.RawMessage          `json:"generation_batches"`
		Contexts map[string]json.RawMessage `json:"project_contexts"`
	}
	page := get(server.getConversation, "/api/conversations/"+batch.ConversationID+"?turns=1&compact=1", batch.ConversationID)
	if err := json.Unmarshal(page, &view); err != nil || len(view.Batches) != 1 || len(view.Contexts) != 1 {
		t.Fatalf("expected one compact batch and project context: %v", err)
	}
	for _, projectContext := range view.Contexts {
		validate("project-context", projectContext)
	}
	validate("generation-batch", view.Batches[0])
	var compact struct {
		Attachments []json.RawMessage `json:"attachments"`
	}
	if err := json.Unmarshal(view.Batches[0], &compact); err != nil || len(compact.Attachments) != 2 {
		t.Fatalf("expected two compact attachments: %v", err)
	}
	for i, attachment := range compact.Attachments {
		validate("attachment", attachment)
		var header documents.Snapshot
		if err := json.Unmarshal(attachment, &header); err != nil || !header.Deferred || len(header.SectionRanges) == 0 {
			t.Fatalf("expected deferred sections: %v", err)
		}
		if (i == 0 && header.Memory == nil) || (i == 1 && header.AppContext == nil) {
			t.Fatal("compact header lost the source reference")
		}
	}
}

func contractBatch(t *testing.T, store *persistence.SQLiteStore, snapshot persistence.ProviderSnapshot) (persistence.Project, persistence.GenerationBatch) {
	t.Helper()
	ctx := t.Context()
	ref := apprefs.Reference{
		Format: "cove.app-context/1", Instance: "12345678-1234-1234-1234-123456789abc",
		Release: strings.Repeat("a", 48), Name: "Notes", Publisher: "personal", App: "notes", Version: "1.0.0",
		Guide: "A local notebook", Result: apprefs.Result{Items: &[]apprefs.Item{{Label: "Chosen note", Content: "Selected record"}}},
		CapturedAt: "2026-11-30T00:00:00Z",
	}
	raw, err := json.Marshal(ref)
	if err != nil {
		t.Fatal(err)
	}
	source, err := documents.Parse(ctx, documents.Input{Name: "Notes.covecontext", Data: raw})
	if err != nil {
		t.Fatal(err)
	}
	memory, err := documents.Parse(ctx, documents.Input{Name: "note.txt", Data: []byte("First\nSecond")})
	if err != nil {
		t.Fatal(err)
	}
	memory.Memory = &documents.MemoryReference{ID: "note", Scope: "global", Revision: 1}
	project, err := store.SaveProject(ctx, "", persistence.ProjectInput{Name: "Notes"})
	if err != nil {
		t.Fatal(err)
	}
	project, err = store.AddProjectSource(ctx, project.ID, project.Revision, source)
	if err != nil {
		t.Fatal(err)
	}
	conversation, err := store.CreateProjectConversation(ctx, "Notes", project.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	_, expected, err := store.PreviewProjectContext(ctx, conversation.ID)
	if err != nil {
		t.Fatal(err)
	}
	input := persistence.BeginGenerationBatchInput{
		ConversationID: conversation.ID, ExpectedProject: &expected, ClientRequestID: "first", Body: "Question",
		Targets: []persistence.GenerationTargetInput{{ProviderID: snapshot.ProviderID, ModelID: snapshot.ModelID, Snapshot: snapshot}},
	}
	finish := func() persistence.GenerationBatch {
		t.Helper()
		batch, err := store.BeginGenerationBatch(ctx, input)
		if err != nil {
			t.Fatal(err)
		}
		if err := store.CompleteGeneration(ctx, persistence.CompleteGenerationInput{GenerationID: batch.Targets[0].Generation.ID, Body: "Answer"}); err != nil {
			t.Fatal(err)
		}
		return batch
	}
	finish()
	input.ClientRequestID = "second"
	input.Attachments = []documents.Prepared{memory, source}
	input.InputContent = documents.Prompt(input.Body, input.Attachments)
	input.MiniApp = &persistence.MiniAppScope{Instance: ref.Instance, Release: ref.Release, Revision: 1, Actions: []string{"read"}}
	return project, finish()
}
