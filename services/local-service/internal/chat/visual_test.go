package chat

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/interactive"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestVisualReplyRequiresAdvertisedSingleModelAndHasNoRun(t *testing.T) {
	ctx := context.Background()
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "visual.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	raw, err := os.ReadFile("../../../../packages/api-contract/fixtures/visual-reply.json")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name                          string
		enabled, advertised, accepted bool
	}{
		{"legacy", true, false, false}, {"disabled", false, true, false}, {"visual", true, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			conversation, err := store.CreateConversation(ctx, "Visual")
			if err != nil {
				t.Fatal(err)
			}
			prompt := interactive.Prompt()
			if tc.advertised {
				prompt += interactive.VisualPrompt()
			}
			b, err := store.BeginGenerationBatch(ctx, persistence.BeginGenerationBatchInput{
				Interactive: tc.enabled, ConversationID: conversation.ID, ClientRequestID: tc.name, Body: "Plan a day", SystemPrompt: prompt,
				Targets: []persistence.GenerationTargetInput{{ProviderID: "provider-a", ModelID: "model-a", Snapshot: persistence.ProviderSnapshot{ProviderID: "provider-a", ModelID: "model-a"}}},
			})
			if err != nil {
				t.Fatal(err)
			}
			id := b.Targets[0].Generation.ID
			if err := store.CompleteGeneration(ctx, persistence.CompleteGenerationInput{GenerationID: id, Body: string(raw)}); err != nil {
				t.Fatal(err)
			}
			items, err := store.LoadBatchContext(ctx, conversation.ID)
			if err != nil || len(items) != 1 {
				t.Fatalf("load context: %v", err)
			}
			projected := historyMessages(items[0])[1].Content
			if (projected != string(raw)) != tc.accepted {
				t.Fatal("source eligibility lost during context projection")
			}
			run, err := store.MaterializeCard(ctx, id)
			if !tc.accepted {
				if err == nil {
					t.Fatal("activated a reply outside its original mode")
				}
				return
			}
			if err != nil || run.Visual == nil || run.GenerationID != id || run.CanContinue {
				t.Fatalf("invalid visual materialization: %v", err)
			}
			if _, err := store.SaveCard(ctx, interactive.Submission{GenerationID: id}); err == nil {
				t.Fatal("persisted local state")
			}
		})
	}
}
