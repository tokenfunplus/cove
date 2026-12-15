package chat

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

func TestPhoneThreadKeepsDesktopContextPrivate(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	settings, err := store.GetSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	settings.SystemPrompt = "Desktop only"
	settings.ActiveModelSet = []persistence.ActiveModelTarget{{ProviderID: localmodels.ProviderID, ModelID: localmodels.Gemma3ID}}
	if err := store.UpdateSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	p := testProfile()
	p.Kind = provider.KindLocal
	p.ID = localmodels.ProviderID
	upstream := &fakeProvider{stream: &fakeStream{events: []provider.Event{
		{Type: provider.EventDelta, Delta: "Local reply"}, {Type: provider.EventCompleted},
	}}}
	s := NewServiceWithSettings(store, fakeProviderSource{profile: p}, upstream, store)
	if _, err := s.OpenPhoneThread(ctx, "remote", cancel); !errors.Is(err, ErrLocalOnly) {
		t.Fatal(err)
	}
	thread, err := s.OpenPhoneThread(ctx, localmodels.ChatID, cancel)
	if err != nil {
		t.Fatal(err)
	}
	defer thread.Close()
	started, err := thread.Send(ctx, "only-once", "Hello")
	if err != nil || !thread.Owns(started.Batch) {
		t.Fatal(err)
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		b, err := s.GetGenerationBatch(ctx, started.Batch.ID)
		if err != nil {
			t.Fatal(err)
		}
		if b.State == persistence.GenerationBatchCompleted {
			if b.SystemPrompt != "" || b.Targets[0].ModelID != localmodels.ChatID || b.ProjectContext != nil {
				t.Fatal("unexpected desktop context")
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("failed to complete", b.State)
		}
		time.Sleep(time.Millisecond)
	}
	replay, err := thread.Send(ctx, "only-once", "Hello")
	if err != nil || replay.Batch.ID != started.Batch.ID || upstream.streamCalls() != 1 {
		t.Fatal("replay started another turn", err)
	}
	messages := upstream.lastMessages()
	if len(messages) != 1 || messages[0].Content != "Hello" {
		t.Fatal("workspace prompt leaked")
	}
	if _, err := s.StartGenerationBatch(ctx, SendInput{ConversationID: thread.ID(), ClientRequestID: "desktop", Body: "private"}); !errors.Is(err, ErrGenerationInProgress) {
		t.Fatal("desktop send entered phone thread", err)
	}
	if _, err := s.StartGenerationBatch(ctx, SendInput{ConversationID: thread.ID(), ClientRequestID: started.Batch.ClientRequestID, Body: "Hello"}); !errors.Is(err, ErrGenerationInProgress) {
		t.Error("desktop replay entered phone thread", err)
	}
	view, err := s.ReadConversation(ctx, thread.ID())
	if err != nil || view.Kind != "chat" || len(view.Messages) != 2 {
		t.Fatal("unexpected saved chat", err)
	}
	thread.Close()
	if _, err := thread.Send(ctx, "only-once", "Hello"); !errors.Is(err, ErrLocalOnly) {
		t.Error("closed lease replayed its saved turn", err)
	}
	next, err := s.OpenPhoneThread(ctx, localmodels.ChatID, cancel)
	if err != nil {
		t.Fatal(err)
	}
	defer next.Close()
	if err := s.DeleteConversation(t.Context(), next.ID()); err != nil || ctx.Err() == nil {
		t.Fatal("deletion did not revoke", err)
	}
	if _, err := thread.Send(t.Context(), "expired", "Hello"); err == nil {
		t.Fatal("expired lease admitted")
	}
}
