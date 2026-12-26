package chat

import (
	"errors"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

func TestProjectPolicyChecksCurrentAndHistoricalMembershipBeforeDiscovery(t *testing.T) {
	ctx := t.Context()
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	profiles := &countedLocalProfiles{fakeProviderSource: fakeProviderSource{profile: testProfile()}}
	upstream := &fakeProvider{stream: &fakeStream{events: []provider.Event{{Type: provider.EventDelta, Delta: "Answer"}, {Type: provider.EventCompleted}}}}
	service := NewService(store, profiles, upstream)
	p, err := service.SaveProject(ctx, "", persistence.ProjectInput{Name: "Personal"})
	if err != nil {
		t.Fatal(err)
	}
	c, err := service.CreateConversation(ctx, "Originally ungrouped")
	if err != nil {
		t.Fatal(err)
	}
	input := SendInput{ConversationID: c.ID, ClientRequestID: "remote", Body: "A question", ProviderID: testProfile().ID, ModelID: testProfile().Model}
	remote, err := service.StartGenerationBatch(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	waitFileBatch(t, service, remote.Batch.ID)
	checks, calls := profiles.checks, upstream.calls
	privacy, err := OpenPrivacy(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	service.SetPrivacy(privacy)
	if err := service.SetProjectLocal(ctx, p.ID, true); err != nil {
		t.Fatal(err)
	}
	if err := service.MoveProjectConversation(ctx, c.ID, p.ID, c.MembershipRevision); err != nil {
		t.Fatal(err)
	}
	if _, err := service.RetryGenerationTarget(ctx, remote.Batch.Targets[0].ID, "retry"); !errors.Is(err, ErrPrivateProject) {
		t.Fatalf("pre-move retry: %v", err)
	}
	input.ClientRequestID = "follow-up"
	if _, err := service.StartGeneration(ctx, input); !errors.Is(err, ErrPrivateProject) {
		t.Fatalf("legacy request: %v", err)
	}
	for _, edit := range []string{"", remote.Batch.ID} {
		input.EditOfBatchID = edit
		for _, web := range []bool{false, true} {
			input.WebSearchEnabled = web
			if _, err := service.StartGenerationBatch(ctx, input); !errors.Is(err, ErrPrivateProject) {
				t.Fatalf("protected follow-up (web %v, edit %q): %v", web, edit, err)
			}
		}
	}
	side, err := service.CreateProjectConversation(ctx, "Side chat", "", c.ID)
	if err != nil {
		t.Fatal(err)
	}
	input.EditOfBatchID, input.WebSearchEnabled, input.ConversationID = "", false, side.ID
	if _, err := service.StartGenerationBatch(ctx, input); !errors.Is(err, ErrPrivateProject) {
		t.Fatalf("side request: %v", err)
	}
	if profiles.checks != checks || upstream.calls != calls {
		t.Fatal("rejected request contacted a Provider")
	}
	// A caller that omits the window toggle still gets a durable local Batch.
	profiles.profile.ID = localmodels.ProviderID
	profiles.profile.Kind = provider.KindLocal
	upstream.stream = &fakeStream{events: []provider.Event{{Type: provider.EventDelta, Delta: "Local"}, {Type: provider.EventCompleted}}}
	input.ProviderID, input.ModelID = localmodels.ProviderID, localmodels.Gemma3ID
	_, expected, err := service.PreviewProjectContext(ctx, side.ID)
	if err != nil {
		t.Fatal(err)
	}
	input.ExpectedProject = &expected
	local, err := service.StartGenerationBatch(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	waitFileBatch(t, service, local.Batch.ID)
	if err := service.MoveProjectConversation(ctx, side.ID, "", side.MembershipRevision); !errors.Is(err, ErrProjectLocalExit) {
		t.Fatalf("moved without confirmation: %v", err)
	}
	if err := service.MoveProjectConversation(ctx, side.ID, "", side.MembershipRevision, true); err != nil {
		t.Fatal(err)
	}
	input.ProviderID, input.ModelID, input.EditOfBatchID, input.ClientRequestID = testProfile().ID, testProfile().Model, local.Batch.ID, "edit"
	if _, err := service.StartGenerationBatch(ctx, input); !errors.Is(err, ErrPrivateProject) {
		t.Fatalf("protected historical edit: %v", err)
	}
	if err := service.DeleteProject(ctx, p.ID, p.Revision, false, "", ""); !errors.Is(err, ErrProjectLocalExit) {
		t.Fatalf("dissolved without confirmation: %v", err)
	}
	if err := service.DeleteProject(ctx, p.ID, p.Revision, false, "", "", true); err != nil {
		t.Fatal(err)
	}
	saved, err := store.GetGenerationBatch(ctx, local.Batch.ID)
	if err != nil || !saved.LocalOnly {
		t.Fatalf("saved local policy missing after removal: %v", err)
	}
}
