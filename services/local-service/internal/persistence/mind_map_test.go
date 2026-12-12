package persistence

import (
	"context"
	"errors"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/mindmap"
)

func TestMindMapBranchesFreezeTheirOwnHistory(t *testing.T) {
	ctx := context.Background()
	store, e := OpenSQLite(":memory:")
	if e != nil {
		t.Fatal(e)
	}
	defer store.Close()
	c, e := store.CreateConversation(ctx, "Notes")
	if e != nil {
		t.Fatal(e)
	}
	targets := []GenerationTargetInput{{ProviderID: "fixture", ModelID: "one", Snapshot: ProviderSnapshot{ProviderID: "fixture", ModelID: "one"}}}
	first := BeginGenerationBatchInput{ConversationID: c.ID, ClientRequestID: "map", Body: "Map this", Targets: targets, MapSource: mindmap.Capture("Notes", []string{"Original source. Another unused excerpt."})}
	stale := first
	stale.MapHistoryGeneration = "not-the-selected-generation"
	if _, err := store.BeginGenerationBatch(ctx, stale); !errors.Is(err, ErrContextDispositionRequired) {
		t.Fatal("stale history was admitted", err)
	}
	b, e := store.BeginGenerationBatch(ctx, first)
	if e != nil {
		t.Fatal(e)
	}
	answer := "About the original.\n```json\n" + `{"title":"Map","branches":[{"label":"Topic","stops":[{"label":"Item","source":1}]}]}` + "\n```"
	if e = store.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: b.Targets[0].Generation.ID, Body: answer}); e != nil {
		t.Fatal(e)
	}
	next := BeginGenerationBatchInput{ConversationID: c.ID, ClientRequestID: "later", Body: "Continue.", Targets: targets}
	b, e = store.BeginGenerationBatch(ctx, next)
	if e != nil {
		t.Fatal(e)
	}
	if e = store.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: b.Targets[0].Generation.ID, Body: "Proceed."}); e != nil {
		t.Fatal(e)
	}
	next.ClientRequestID = "fork"
	next.EditOfBatchID = b.ID
	fork, e := store.BeginGenerationBatch(ctx, next)
	if e != nil {
		t.Fatal(e)
	}
	if e = store.DeleteConversation(ctx, c.ID); e != nil {
		t.Fatal(e)
	}
	view, e := store.LoadConversation(ctx, fork.ConversationID)
	if e != nil {
		t.Fatal(e)
	}
	if m := view.Messages[1]; m.MindMap == nil || m.MindMapProse == nil || *m.MindMapProse != "About the original." || m.MindMap.Branches[0].Stops[0].Quote != "Original source." {
		t.Fatal("branched history lost its map after source deletion")
	}
	if got := view.Messages[1].MindMapExcerpts; len(got) != 2 || got[1] != "Another unused excerpt." {
		t.Fatalf("branched source excerpts = %q", got)
	}
}
