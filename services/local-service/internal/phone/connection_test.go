package phone

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

type phoneFixture struct{ calls atomic.Int32 }

func TestPhoneCloseWaitsForWorkerCleanup(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		c := &connection{session: &session{ctx: ctx, cancel: cancel}}
		release, closed := make(chan struct{}), make(chan struct{})
		c.workers.Go(func() {
			<-ctx.Done()
			<-release
		})
		go func() {
			c.close()
			close(closed)
		}()
		synctest.Wait()
		if ctx.Err() == nil {
			t.Error("closing the phone view did not cancel its workers")
		}
		select {
		case <-closed:
			t.Error("shutdown returned before model cleanup")
		default:
		}
		close(release)
		<-closed
	})
}

func TestPhoneTimeoutBoundaries(t *testing.T) {
	now := time.Now()
	c := &connection{}
	if c.timeoutReason(now) != "" {
		t.Fatal("idle timeout applied before approval")
	}
	c.active, c.seen = now.Add(-14*time.Minute), now.Add(-299*time.Second)
	if c.timeoutReason(now) != "" || c.timeoutReason(now.Add(time.Second)) != "silence" {
		t.Fatal("heartbeat deadline was not enforced")
	}
	c.seen = now.Add(time.Minute)
	if c.timeoutReason(c.seen) != "idle" {
		t.Fatal("heartbeats extended the user activity deadline")
	}
}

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

func TestRejectedChatSendCanBeReconciledWithoutDisconnect(t *testing.T) {
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	f := &phoneFixture{}
	svc := chat.NewService(store, f, f)
	ctx, cancel := context.WithCancel(t.Context())
	var out bytes.Buffer
	c := connection{session: &session{ctx: ctx, cancel: cancel, chat: svc}, model: localmodels.ChatID, out: &out, turns: map[string]turn{}}
	defer c.close()
	// A busy Mac rejects the send while Stop or a reconnect status check is in flight.
	other, err := svc.OpenPhoneThread(ctx, localmodels.ChatID, cancel)
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	const id = "00000000000000000000000000000001"
	for _, kind := range []string{"send", "stop", "status"} {
		out.Reset()
		msg := request{Kind: kind, ID: id}
		if kind == "send" {
			msg.Body = "Hello"
		}
		data, _ := json.Marshal(msg)
		if err = c.command(data); err != nil {
			t.Fatalf("%s after refusal ended the session: %v", kind, err)
		}
		var reply response
		if json.Unmarshal(out.Bytes(), &reply) != nil || reply.Kind != "error" || reply.ID != id {
			t.Fatal("missing recoverable send error")
		}
	}
	if f.calls.Load() != 0 || len(c.turns) != 0 || ctx.Err() != nil {
		t.Fatal("refused request was admitted or disconnected")
	}
	if err := c.command([]byte(`{"kind":"stop","id":"00000000000000000000000000000002"}`)); err == nil {
		t.Fatal("unrelated request accepted")
	}
}

func TestRecoveryProbeEchoesSequenceWithoutRenewingIdle(t *testing.T) {
	var out bytes.Buffer
	previous := time.Now().Add(-time.Minute)
	c := connection{session: &session{ctx: t.Context()}, out: &out, active: previous, seen: previous}
	if err := c.command([]byte(`{"kind":"ping","seq":9}`)); err != nil {
		t.Fatal(err)
	}
	var response response
	if json.Unmarshal(out.Bytes(), &response) != nil || response.Kind != "pong" || response.Seq != 9 || !c.active.Equal(previous) || !c.seen.After(previous) {
		t.Fatal("invalid recovery or user activity")
	}
}

func TestIdleNoticeIsExplicitAndCannotExtendTheSession(t *testing.T) {
	now := time.Now()
	var out bytes.Buffer
	c := connection{session: &session{ctx: t.Context()}, out: &out, active: now.Add(-14 * time.Minute), seen: now}
	c.status.Expires = now.Add(time.Hour).Unix()
	if got := c.pong(now, 4); got.State != "idle" || got.Seconds != 60 || got.Seq != 4 {
		t.Fatal("missing idle notice")
	}
	if c.pong(now.Add(-61*time.Second), 0).Seconds != 0 {
		t.Fatal("early notice")
	}
	if err := c.command([]byte(`{"kind":"continue"}`)); err != nil || c.active.Before(now) {
		t.Fatal("activity did not resume")
	}
	c.active = now.Add(-14 * time.Minute)
	c.status.Expires = now.Add(30 * time.Second).Unix()
	before := c.active
	if got := c.pong(now, 0); got.State != "duration" || got.Seconds != 30 {
		t.Fatal("missing duration notice")
	}
	if err := c.command([]byte(`{"kind":"continue"}`)); err != nil || !c.active.Equal(before) {
		t.Fatal("session maximum changed")
	}
	if err := c.command([]byte(`{"kind":"continue","body":"extra"}`)); err == nil {
		t.Fatal("unexpected payload")
	}
}
