package chat

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

// Block the parser independently of service state. A second conversation
// must be admitted before parsing finishes. The first must still revalidate
// the model selection it resolved before entering the parser.
func TestAttachmentParsingDoesNotReserveAdmission(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	settings := persistence.Settings{Theme: "system", Locale: "en", ActiveModelSet: []persistence.ActiveModelTarget{{ProviderID: "one", ModelID: "model"}}}
	if err = store.UpdateSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	upstream := admissionProbe{starts: make(chan string, 2)}
	s := NewServiceWithSettings(store, fakeProviderProfiles("one", "two"), upstream, store)
	defer s.ClearChatData(ctx)
	a, err := store.CreateConversation(ctx, "A")
	if err != nil {
		t.Fatal(err)
	}
	b, err := store.CreateConversation(ctx, "B")
	if err != nil {
		t.Fatal(err)
	}
	entered, release := make(chan struct{}), make(chan struct{})
	s.SetDocumentParser(func(ctx context.Context, in documents.Input) (documents.Prepared, error) {
		close(entered)
		select {
		case <-ctx.Done():
			return documents.Prepared{}, ctx.Err()
		case <-release:
		}
		return documents.Parse(ctx, in)
	})
	parsed, other := make(chan error, 1), make(chan error, 1)
	go func() {
		_, err := s.StartGenerationBatch(ctx, SendInput{ConversationID: a.ID, ClientRequestID: "a", Body: "A", Attachments: []documents.Input{{Name: "test.txt", Data: []byte("test")}}})
		parsed <- err
	}()
	select {
	case <-entered:
	case err := <-parsed:
		t.Fatalf("never parsed: %v", err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	go func() {
		second, err := s.StartGenerationBatch(ctx, SendInput{ConversationID: b.ID, ClientRequestID: "b", Body: "B"})
		if err == nil {
			_, err = s.CancelGenerationBatch(ctx, second.Batch.ID)
		}
		other <- err
	}()
	select {
	case err := <-other:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(time.Second):
		t.Error("independent admission blocked by file parsing")
	}
	settings.ActiveModelSet[0].ProviderID = "two"
	if err = store.UpdateSettings(ctx, settings); err != nil {
		t.Error(err)
	}
	close(release)
	if err = <-parsed; !errors.Is(err, ErrGenerationSelectionChanged) {
		t.Fatalf("stale selection admitted: %v", err)
	}
	view, err := store.LoadConversation(ctx, a.ID)
	if err != nil || len(view.Messages) != 0 {
		t.Fatal("unexpected saved input", err)
	}
}

func TestAttachmentAdmissionRechecksSourceAndCancellation(t *testing.T) {
	for _, tc := range []struct {
		name string
		want error
	}{
		{"cancel", context.Canceled},
		{"released source", documents.ErrInvalidDocument},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store, err := persistence.OpenSQLite(":memory:")
			if err != nil {
				t.Fatal(err)
			}
			defer store.Close()
			upstream := &fakeProvider{}
			s := NewService(store, fakeProviderProfiles("one"), upstream)
			defer s.ShutdownGenerations()
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			c, err := store.CreateConversation(ctx, "Test")
			if err != nil {
				t.Fatal(err)
			}
			draft, err := documents.Parse(ctx, documents.Input{Name: "draft.txt", Data: []byte("draft")})
			if err != nil {
				t.Fatal(err)
			}
			source, err := s.registerDraftSource(ctx, "session", draft, 0)
			if err != nil {
				t.Fatal(err)
			}
			s.SetDocumentParser(func(ctx context.Context, input documents.Input) (documents.Prepared, error) {
				result, err := documents.Parse(ctx, input)
				if tc.want == context.Canceled {
					cancel()
				} else {
					s.ReleaseWebSource(ctx, "session", source.SourceToken)
				}
				return result, err
			})
			_, err = s.StartGenerationBatch(ctx, SendInput{
				ConversationID: c.ID, ClientRequestID: "test", Body: "Question", ProviderID: "one", ModelID: "model",
				Attachments:    []documents.Input{{Name: "file.txt", Data: []byte("test")}},
				WebSourceOwner: "session", WebSourceTokens: []string{source.SourceToken},
			})
			if !errors.Is(err, tc.want) {
				t.Fatal("unexpected admission result", err)
			}
			view, err := store.LoadConversation(t.Context(), c.ID)
			if err != nil || len(view.Messages) != 0 || upstream.streamCalls() != 0 {
				t.Fatal("stale command reached admission", err)
			}
		})
	}
}
