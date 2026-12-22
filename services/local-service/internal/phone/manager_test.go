package phone

import (
	"context"
	"encoding/json"
	"github.com/tokenfunplus/cove/services/local-service/internal/phonepeer"
	"io"
	"testing"
	"time"
)

func TestGrantBoundToAttemptAndApproval(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	s := &session{ctx: ctx, recovery: "test-only", cancel: cancel, approve: make(chan Control, 1), done: make(chan struct{}), lease: time.Now().Add(5 * time.Second),
		status: Status{State: "scan", Attempt: "a", Models: []Choice{{ID: "local", Name: "Local"}}, Expires: time.Now().Unix() + 15}}
	m := Manager{current: s}
	events := make(chan phonepeer.Event, 1)
	out, input := io.Pipe()
	defer out.Close()
	go func() { defer close(s.done); s.handle(input, events) }()
	events <- phonepeer.Event{Open: true}
	var compare response
	dec := json.NewDecoder(out)
	if err := dec.Decode(&compare); err != nil || compare.Recovery != "" || compare.Kind != "compare" || len(compare.Code) != 6 {
		t.Fatal("expected code", err)
	}
	for _, bad := range []Control{
		{Action: "approve", Attempt: "stale", Code: compare.Code, Model: "local"},
		{Action: "approve", Attempt: "a", Code: "wrong", Model: "local"},
		{Action: "approve", Attempt: "a", Code: compare.Code, Model: "other"},
		{Action: "approve", Attempt: "a", Code: compare.Code, Apps: []string{"other"}},
	} {
		m.Control(bad)
		if s.snapshot().State != "compare" {
			t.Fatal("incorrect approval")
		}
	}
	m.Control(Control{Action: "approve", Attempt: "a", Code: compare.Code, Model: "local"})
	var allowed response
	if err := dec.Decode(&allowed); err != nil || allowed.Model != "Local" || allowed.Recovery != s.recovery || allowed.Kind != "allowed" || allowed.RecoverySeconds != 300 || len(allowed.Apps) != 0 {
		t.Fatal("wrong scopes", err)
	}
	events <- phonepeer.Event{Data: []byte(`{"kind":"highlights"}`)}
	select {
	case <-s.done:
	case <-time.After(time.Second):
		t.Fatal("ungranted operation accepted")
	}
}

func TestPhoneInputBoundaries(t *testing.T) {
	c := &connection{session: &session{ctx: t.Context()}, out: io.Discard}
	for _, data := range []string{`{"kind":"approve"}`, `{"kind":"send","model":"cloud"}`, `{"kind":"stop"}`,
		`{"kind":"highlights","sql":"test"}`, `{"kind":"send","id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","body":"sample"}`, `{"kind":"ping"}{}`} {
		if c.command([]byte(data)) == nil {
			t.Fatal("unexpected frame accepted")
		}
	}
}

func TestExpiredLeaseCannotBeApprovedBetweenWatchdogTicks(t *testing.T) {
	for _, deadline := range []string{"launcher", "invitation"} {
		t.Run(deadline, func(t *testing.T) {
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			s := &session{ctx: ctx, cancel: cancel, approve: make(chan Control, 1), lease: time.Now().Add(time.Minute),
				status: Status{State: "compare", Attempt: "attempt", Code: "123456", Models: []Choice{{ID: "model"}}, Expires: time.Now().Add(time.Minute).Unix()}}
			if deadline == "launcher" {
				s.lease = time.Now().Add(-time.Millisecond)
			} else {
				s.status.Expires = time.Now().Unix()
			}
			m := Manager{current: s}
			status := m.Control(Control{Action: "approve", Attempt: "attempt", Code: "123456", Model: "model"})
			if status.Reason != deadline || status.State == "approving" || len(s.approve) != 0 || ctx.Err() == nil {
				t.Fatal("an expired invitation was still eligible for approval")
			}
		})
	}
}

func TestPhoneEndReasons(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	now := time.Now()
	s := &session{ctx: ctx, cancel: cancel, lease: now.Add(time.Second), status: Status{State: "connected", Expires: now.Unix()}}
	if s.liveLocked(now) || s.status.Reason != "duration" {
		t.Fatal("missing session expiry")
	}
	s.recordEnd("phone")
	if s.status.Reason != "duration" {
		t.Fatal("replaced first reason")
	}
	if stopReason("raw message") != "mac" || stopReason("lock") != "lock" {
		t.Fatal("unexpected stop reason")
	}
}
