package persistence

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/interactive"
)

func TestVisualRecordsUpgradeRestoreAndLifetime(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "local.sqlite")
	store, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if store != nil {
			store.Close()
		}
	}()
	reopen := func() {
		if err := store.Close(); err != nil {
			t.Fatal(err)
		}
		store, err = OpenSQLite(path)
		if err != nil {
			t.Fatal(err)
		}
	}
	conversation, err := store.CreateConversation(ctx, "Before state migration")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.db.Exec(removeMemorySchema + "DROP TABLE visual_records; PRAGMA user_version=35;"); err != nil {
		t.Fatal(err)
	}
	reopen()
	if pragmaInt(t, store.db, "user_version") != schemaVersion {
		t.Fatal("migration failed")
	}
	raw, err := os.ReadFile("../../../../packages/api-contract/fixtures/visual-reply.json")
	if err != nil {
		t.Fatal(err)
	}
	b, err := store.BeginGenerationBatch(ctx, BeginGenerationBatchInput{
		Interactive: true, ConversationID: conversation.ID, ClientRequestID: "visual", Body: "Model", SystemPrompt: interactive.Prompt() + interactive.VisualPrompt(),
		Targets: []GenerationTargetInput{{ProviderID: "a", ModelID: "b", Snapshot: ProviderSnapshot{ProviderID: "a", ModelID: "b"}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	id := b.Targets[0].Generation.ID
	if err := store.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: id, Body: "Surrounding prose\n\n\x60\x60\x60cove-ui\n" + string(raw) + "\n\x60\x60\x60"}); err != nil {
		t.Fatal(err)
	}
	state := []byte(`{"version":1,"fields":{"cap":{"value":430}},"scenarios":[]}`)
	save := VisualInput{State: state}
	first, err := store.SaveVisual(ctx, id, false, save)
	if err != nil || first.Revision < 1 {
		t.Fatal("save", err)
	}
	if _, err = store.SaveVisual(ctx, id, false, save); !errors.Is(err, ErrLibraryConflict) {
		t.Fatal("stale create", err)
	}
	save.Revision = first.Revision
	next, err := store.SaveVisual(ctx, id, false, save)
	if err != nil || next.Revision == first.Revision {
		t.Fatal("update", err)
	}
	if _, err = store.SaveVisual(ctx, id, false, save); !errors.Is(err, ErrLibraryConflict) {
		t.Fatal("stale update", err)
	}
	if err = store.DeleteVisual(ctx, id, false, first.Revision); !errors.Is(err, ErrLibraryConflict) {
		t.Fatal("stale delete", err)
	}
	app, err := store.SaveVisual(ctx, "", true, VisualInput{GenerationID: id, Title: "Trip", State: state})
	if err != nil {
		t.Fatal(err)
	}
	for _, target := range []struct {
		id       string
		app      bool
		revision int64
	}{{id, false, next.Revision}, {app.ID, true, app.Revision}} {
		for _, invalid := range []string{
			`{"version":1,"fields":{"cap":{"value":1001}},"scenarios":[]}`,
			`{"version":1,"fields":{"missing":{"value":450}},"scenarios":[]}`,
			`{"version":1,"fields":{"cap":{"text":"wrong type"}},"scenarios":[]}`,
			`{"version":1,"fields":{"cap":null},"scenarios":[]}`,
			`{"version":1,"fields":{},"scenarios":[{"title":"Old","fields":{"cap":{"value":12}}}]}`,
			`{"version":1,"fields":{},"fields":{},"scenarios":[]}`,
		} {
			if _, e := store.SaveVisual(ctx, target.id, target.app, VisualInput{Revision: target.revision, State: []byte(invalid)}); !errors.Is(e, ErrLibraryInput) {
				t.Fatal("incompatible snapshot", e)
			}
		}
	}
	reopen()
	remembered, err := store.VisualRecord(ctx, id, false)
	if err != nil || string(remembered.State) != string(state) || remembered.Revision != next.Revision {
		t.Fatal("reload", err)
	}
	list, err := store.ListVisualApps(ctx)
	if err != nil || len(list) != 1 || list[0].ID != app.ID || list[0].State != nil || list[0].Visual != nil {
		t.Fatal("metadata", err)
	}
	var document string
	if err := store.db.QueryRow("SELECT document FROM visual_records WHERE id=?", app.ID).Scan(&document); err != nil || strings.Contains(document, "Surrounding prose") {
		t.Fatal("copied extra content", err)
	}
	if err = store.DeleteConversation(ctx, conversation.ID); err != nil {
		t.Fatal(err)
	}
	forgotten, err := store.VisualRecord(ctx, id, false)
	if err != nil || forgotten.Revision != 0 || forgotten.State != nil {
		t.Fatal("orphaned reply", err)
	}
	opened, err := store.VisualRecord(ctx, app.ID, true)
	if err != nil || opened.Visual == nil || string(opened.State) != string(state) {
		t.Fatal("independent copy", err)
	}
	if err = store.DeleteVisual(ctx, app.ID, false, app.Revision); !errors.Is(err, ErrLibraryConflict) {
		t.Fatal("wrong namespace", err)
	}
	if err = store.DeleteVisual(ctx, app.ID, true, app.Revision); err != nil {
		t.Fatal(err)
	}
}

func TestVisualStateEnvelope(t *testing.T) {
	for _, s := range []string{`{}`, `{"version":1,"fields":{}}`, `{"version":1,"fields":{},"scenarios":null}`, `{"version":2,"fields":{},"scenarios":[]}`, `{"version":1,"fields":{},"scenarios":[],"script":true}`, `{"version":1,"fields":{},"scenarios":[{}]}`, strings.Repeat(" ", 256<<10) + `{"version":1,"fields":{},"scenarios":[]}`} {
		if interactive.ValidVisualState([]byte(s), interactive.Visual{"id": "root", "type": "Text"}) {
			t.Fatal("accepted invalid state")
		}
	}
}
