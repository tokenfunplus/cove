package chat

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestQueuedInstructionRejectsProviderRevisionChange(t *testing.T) {
	ctx := context.Background()
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "steering.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	settings := persistence.Settings{Locale: "en", Theme: "system", ActiveModelSet: []persistence.ActiveModelTarget{{ProviderID: "one", ModelID: "test-model"}}}
	if err = store.UpdateSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	conversation, err := store.CreateConversation(ctx, "Before change")
	if err != nil {
		t.Fatal(err)
	}
	profiles := fakeProviderProfiles("one")
	old := profiles.profiles["one"]
	changed := old
	changed.UpdatedAt = old.UpdatedAt.Add(time.Minute)
	profiles.profiles["one"] = changed
	service := NewServiceWithSettings(store, profiles, &fakeProvider{}, store)
	_, err = service.StartGenerationBatch(ctx, SendInput{
		ConversationID: conversation.ID, ClientRequestID: "queued", Body: "Follow up",
		ExpectedTargets: []ExpectedGenerationTarget{{ProviderID: "one", ModelID: "test-model"}},
		Steering:        &SteeringExpectation{GenerationID: "previous", ProviderUpdatedAt: old.UpdatedAt},
	})
	if !errors.Is(err, ErrGenerationSelectionChanged) {
		t.Fatalf("stale profile accepted: %v", err)
	}
	view, err := store.LoadConversation(ctx, conversation.ID)
	if err != nil || len(view.Messages) != 0 {
		t.Fatalf("stale follow-up created history: %v", err)
	}
}
