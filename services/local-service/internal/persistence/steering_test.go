package persistence

import (
	"context"
	"errors"
	"testing"
)

func TestSteeringAdmission(t *testing.T) {
	ctx := context.Background()
	store := projectTestStore(t)
	c, err := store.CreateConversation(ctx, "Steering")
	if err != nil {
		t.Fatal(err)
	}
	begin := func(request, generation, edit, destination string) (GenerationBatch, error) {
		target := GenerationTargetInput{ProviderID: "p", ModelID: "model", Snapshot: ProviderSnapshot{ProviderID: "p", ModelID: "model", Destination: destination}}
		return store.BeginGenerationBatch(ctx, BeginGenerationBatchInput{
			ConversationID: c.ID, Body: "Question", ClientRequestID: request, Targets: []GenerationTargetInput{target},
			SteeringGenerationID: generation, EditOfBatchID: edit,
		})
	}
	source, err := begin("source", "", "", "original")
	if err != nil {
		t.Fatal(err)
	}
	id := source.Targets[0].Generation.ID
	if err = store.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: id, Body: "Reply"}); err != nil {
		t.Fatal(err)
	}
	if _, err = begin("wrong-destination", id, "", "changed"); !errors.Is(err, ErrProviderProfileChanged) {
		t.Fatalf("changed destination: %v", err)
	}
	if _, err = begin("wrong-attempt", "replaced", "", "original"); !errors.Is(err, ErrContextDispositionChanged) {
		t.Fatalf("changed attempt: %v", err)
	}
	if _, err = begin("redirect-completed", id, source.ID, "original"); !errors.Is(err, ErrContextDispositionChanged) {
		t.Fatalf("completed redirect: %v", err)
	}
	next, err := begin("follow-up", id, "", "original")
	if err != nil {
		t.Fatal(err)
	}
	nextID := next.Targets[0].Generation.ID
	if err = store.TerminateGeneration(ctx, TerminateGenerationInput{GenerationID: nextID, State: GenerationStopped}); err != nil {
		t.Fatal(err)
	}
	if _, err = begin("stale", id, "", "original"); !errors.Is(err, ErrContextDispositionChanged) {
		t.Fatalf("another window sent first: %v", err)
	}
	if _, err = begin("stopped", nextID, "", "original"); !errors.Is(err, ErrContextDispositionChanged) {
		t.Fatalf("stopped follow-up: %v", err)
	}
	retry, err := begin("follow-up", id, "", "original")
	if err != nil || retry.ID != next.ID {
		t.Fatalf("lost idempotency: %v", err)
	}
	redirected, err := begin("redirect", nextID, next.ID, "original")
	if err != nil || redirected.ConversationID == c.ID {
		t.Fatalf("expected new branch: %v", err)
	}
}
