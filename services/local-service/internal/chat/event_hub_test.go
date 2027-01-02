package chat

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type delayedTerminalBatchRead struct {
	persistence.ChatStore
	entered chan struct{}
	release chan struct{}
}

func (s *delayedTerminalBatchRead) GetGenerationBatch(context.Context, string) (persistence.GenerationBatch, error) {
	close(s.entered)
	<-s.release
	return persistence.GenerationBatch{State: persistence.GenerationBatchStreaming}, nil
}

func TestBatchReplayFollowsPublicationOrderAcrossTargets(t *testing.T) {
	store := &delayedTerminalBatchRead{entered: make(chan struct{}), release: make(chan struct{})}
	s := NewService(store, nil, nil)
	s.batchHub.activate("batch", 2)
	done := make(chan struct{})
	go func() {
		defer close(done)
		s.publishBatchTerminal("batch", GenerationEvent{BatchID: "batch", TargetID: "one", Type: EventCompleted})
	}()
	<-store.entered
	s.publishBatch(GenerationEvent{BatchID: "batch", TargetID: "two", Type: EventDelta, Delta: "x"})
	close(store.release)
	<-done

	first := <-s.batchHub.subscribe(t.Context(), "batch", "", false)
	if first.Type != EventDelta {
		t.Fatal("expected the other target to stream during the terminal read")
	}
	replay := s.batchHub.subscribe(t.Context(), "batch", first.EventID, false)
	select {
	case event := <-replay:
		if event.Type != EventCompleted || event.TargetID != "one" {
			t.Fatal("unexpected event after resuming the comparison")
		}
	default:
		t.Fatal("resuming from the delta skipped a later terminal event")
	}
}

func TestSlowSubscriberDoesNotBlockGenerationOrHealthySubscribers(t *testing.T) {
	for _, kind := range []string{"generation", "batch"} {
		t.Run(kind, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			var publish func(GenerationEvent)
			var subscribe func(string) <-chan GenerationEvent
			if kind == "batch" {
				hub := newBatchEventHub()
				hub.activate("batch", 1)
				publish = func(event GenerationEvent) { hub.publish(event, event.Type == EventCompleted) }
				subscribe = func(after string) <-chan GenerationEvent { return hub.subscribe(ctx, "batch", after, false) }
			} else {
				hub := newEventHub()
				publish = hub.publish
				subscribe = func(after string) <-chan GenerationEvent { return hub.subscribe(ctx, "generation", after, false) }
			}
			slow, healthy := subscribe(""), subscribe("")
			done := make(chan struct{})
			go func() {
				defer close(done)
				for i := 1; i <= 300; i++ {
					event := GenerationEvent{EventID: fmt.Sprint(i), BatchID: "batch", TargetID: "target", GenerationID: "generation", Type: EventDelta, Delta: "x"}
					if i == 300 {
						event.Type = EventCompleted
					}
					publish(event)
					if got := <-healthy; got.EventID != event.EventID {
						t.Errorf("healthy subscriber got event %q, want %q", got.EventID, event.EventID)
						return
					}
				}
			}()
			select {
			case <-done:
			case <-time.After(time.Second):
				t.Fatal("slow subscriber blocked generation")
			}
			if _, open := <-healthy; open {
				t.Fatal("terminal event did not close healthy subscriber")
			}
			lastID, count := "", 0
			for event := range slow {
				lastID = event.EventID
				count++
			}
			if count != 256 {
				t.Fatalf("slow subscriber retained %d events, want 256", count)
			}
			for event := range subscribe(lastID) {
				count++
				if event.EventID != fmt.Sprint(count) {
					t.Fatalf("replay got %q, want %d", event.EventID, count)
				}
			}
			if count != 300 {
				t.Fatalf("replay recovered %d events, want 300", count)
			}
		})
	}
}

func TestBatchReplayRetainsOnlyBoundedRecentEvents(t *testing.T) {
	hub := newBatchEventHub()
	hub.activate("old", 1)
	delta := strings.Repeat("x", maxReplayBytes/2)
	for index := 0; index < 4; index++ {
		hub.publish(GenerationEvent{BatchID: "old", TargetID: "target", Type: EventDelta, Delta: delta}, false)
	}
	stream := hub.streams["old"]
	if len(stream.events) != 2 || stream.bytes != maxReplayBytes {
		t.Fatal("a large completion exceeded the replay budget")
	}
	hub.publish(GenerationEvent{BatchID: "old", TargetID: "target", Type: EventCompleted}, true)
	hub.activate("current", 1)
	if _, open := <-hub.subscribe(context.Background(), "old", "", true); open || len(hub.streams) != 1 {
		t.Fatal("an older terminal batch retained replay after the next start")
	}
}

func TestReplayByteBudgetIncludesReasoning(t *testing.T) {
	for _, mixed := range []bool{false, true} {
		t.Run(fmt.Sprint("mixed=", mixed), func(t *testing.T) {
			var buffer replay
			delta, reasoning := "", strings.Repeat("r", maxReplayBytes/2)
			if mixed {
				delta, reasoning = strings.Repeat("a", maxReplayBytes/4), strings.Repeat("r", maxReplayBytes/4)
			}
			for index := 0; index < 4; index++ {
				buffer.append(GenerationEvent{EventID: fmt.Sprint(index), Delta: delta, ReasoningDelta: reasoning})
			}
			if buffer.bytes != maxReplayBytes || len(buffer.events) != 2 || buffer.events[0].EventID != "2" {
				t.Fatalf("incorrect mixed/reasoning eviction: bytes=%d, events=%d", buffer.bytes, len(buffer.events))
			}
			buffer.append(GenerationEvent{ReasoningDelta: strings.Repeat("r", maxReplayBytes+1)})
			if buffer.bytes != 0 || len(buffer.events) != 0 {
				t.Fatal("an oversized reasoning event exceeded the byte budget")
			}
			buffer.append(GenerationEvent{Delta: "ok", ReasoningDelta: "plan"})
			if buffer.bytes != 6 || len(buffer.events) != 1 {
				t.Fatal("eviction corrupted accounting for subsequent events")
			}
		})
	}
}
