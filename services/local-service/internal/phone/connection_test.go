package phone

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

type phoneFixture struct{ calls atomic.Int32 }

func (*phoneFixture) Resolve(context.Context, string) (provider.Profile, credentials.Secret, error) {
	return provider.Profile{ID: localmodels.ProviderID, Kind: provider.KindLocal, Name: "Fixture", Model: localmodels.ChatID}, credentials.Secret{}, nil
}
func (*phoneFixture) ValidateSelection(context.Context, string, string) error { return nil }
func (*phoneFixture) Validate(context.Context, provider.ValidateInput) (provider.ValidationResult, error) {
	return provider.ValidationResult{}, nil
}
func (f *phoneFixture) Stream(context.Context, provider.CompletionInput) (provider.CompletionStream, error) {
	return &phoneStream{block: f.calls.Add(1) > 1}, nil
}

type phoneStream struct{ block, sent bool }

func (s *phoneStream) Recv(ctx context.Context) (provider.Event, error) {
	if s.block {
		<-ctx.Done()
		return provider.Event{}, ctx.Err()
	}
	if s.sent {
		return provider.Event{Type: provider.EventCompleted}, nil
	}
	s.sent = true
	return provider.Event{Type: provider.EventDelta, Delta: "One reply"}, nil
}
func (*phoneStream) Close() error { return nil }

func TestPhoneSendReplayAndRevocation(t *testing.T) {
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	f := &phoneFixture{}
	svc := chat.NewService(store, f, f)
	var out bytes.Buffer
	c := connection{session: &session{chat: svc, ctx: ctx, cancel: cancel}, model: localmodels.ChatID, out: &out, turns: map[string]turn{}}
	defer c.close()
	msg := []byte(`{"kind":"send","id":"00000000000000000000000000000001","body":"Example"}`)
	if err := c.command(msg); err != nil || c.running == "" {
		t.Fatal("send failed", err, out.String())
	}
	deadline := time.After(3 * time.Second)
	for c.running != "" {
		select {
		case e, ok := <-c.stream:
			if ok {
				c.delta(e)
			} else {
				c.stream = nil
				c.settle()
			}
		case <-c.check:
			c.settle()
		case <-deadline:
			t.Fatal("no terminal event")
		}
	}
	if err := c.command(msg); err != nil || f.calls.Load() != 1 {
		t.Fatal("duplicate generation", err)
	}
	if c.command(bytes.Replace(msg, []byte("Example"), []byte("Other"), 1)) == nil {
		t.Fatal("accepted changed replay")
	}
	done := 0
	for dec := json.NewDecoder(&out); ; {
		var frame response
		if err := dec.Decode(&frame); err == io.EOF {
			break
		} else if err != nil {
			t.Fatal(err)
		}
		if frame.Kind == "done" && frame.State == "completed" {
			done++
		}
	}
	if done != 2 {
		t.Fatal("completed reply missing on replay")
	}
	if err := c.command([]byte(strings.Replace(string(msg), "01", "02", 1))); err != nil || c.running == "" {
		t.Fatal("follow-up failed", err, out.String())
	}
	id := c.turns[c.running].batch
	c.close()
	b, err := svc.GetGenerationBatch(t.Context(), id)
	if err != nil || b.State != persistence.GenerationBatchStopped {
		t.Fatal("revocation left generation running", b.State, err)
	}
}
