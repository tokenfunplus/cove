package chat

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestLocalModelChoiceUsesWorkspacePromptWithoutChangingSelection(t *testing.T) {
	ctx := context.Background()
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	settings, err := store.GetSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	settings.SystemPrompt = "Keep the reply short."
	desktop := persistence.ActiveModelTarget{ProviderID: localmodels.ProviderID, ModelID: localmodels.ChatID}
	settings.ActiveModelSet = []persistence.ActiveModelTarget{desktop}
	if err := store.UpdateSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	service := NewServiceWithSettings(store, nil, nil, store)
	input := SendInput{LocalOnly: true, LocalModelID: localmodels.Gemma3ID}
	targets, prompt, _, err := service.activeModelSet(ctx, input)
	if err != nil || len(targets) != 1 || targets[0].ModelID != localmodels.Gemma3ID || targets[0].ProviderID != localmodels.ProviderID || prompt != settings.SystemPrompt {
		t.Fatalf("expected the selected local target and saved prompt, got %#v and %v", targets, err)
	}
	targets, _, _, err = service.activeModelSet(ctx, SendInput{})
	if err != nil || len(targets) != 1 || targets[0] != desktop {
		t.Fatal("the desktop selection changed")
	}
	input.LocalOnly = false
	if _, _, _, err := service.activeModelSet(ctx, input); !errors.Is(err, ErrLocalOnly) {
		t.Fatal("the override must require local-only admission")
	}
}
