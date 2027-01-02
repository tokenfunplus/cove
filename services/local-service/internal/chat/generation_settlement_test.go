package chat

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

type failedGenerationWrites struct {
	*persistence.SQLiteStore
	blocked atomic.Bool
}

func (s *failedGenerationWrites) CompleteGeneration(ctx context.Context, in persistence.CompleteGenerationInput) error {
	if s.blocked.Load() {
		return errors.New("simulated completion write error")
	}
	return s.SQLiteStore.CompleteGeneration(ctx, in)
}
func (s *failedGenerationWrites) TerminateGeneration(ctx context.Context, in persistence.TerminateGenerationInput) error {
	if s.blocked.Load() {
		return errors.New("simulated termination write error")
	}
	return s.SQLiteStore.TerminateGeneration(ctx, in)
}

func TestGenerationRetriesOnlyTheSave(t *testing.T) {
	for _, tc := range []struct {
		name     string
		legacy   bool
		result   provider.EventType
		terminal EventType
	}{
		{"batch", false, provider.EventCompleted, EventCompleted},
		{"legacy", true, provider.EventCompleted, EventCompleted},
		{"failure", false, provider.EventFailed, EventFailed},
		{"stop", false, provider.EventStopped, EventStopped},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
			defer cancel()
			db, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			st := &failedGenerationWrites{SQLiteStore: db}
			st.blocked.Store(true)
			c, err := st.CreateConversation(ctx, "Test")
			if err != nil {
				t.Fatal(err)
			}
			stream := &fakeStream{events: []provider.Event{{Type: provider.EventStarted}, {Type: provider.EventDelta, Delta: "Body", ReasoningDelta: "Reason"}, {Type: tc.result}}}
			upstream := &fakeProvider{stream: stream}
			s := NewService(st, fakeProviderProfiles("one"), upstream)
			defer s.ShutdownGenerations()
			in := SendInput{ConversationID: c.ID, ClientRequestID: "one", ProviderID: "one", ModelID: "model", Body: "Question"}
			var events <-chan GenerationEvent
			var id string
			if tc.legacy {
				started, e := s.StartGeneration(ctx, in)
				if e != nil {
					t.Fatal(e)
				}
				id = started.Generation.ID
				events, err = s.SubscribeGeneration(ctx, id, "")
			} else {
				started, e := s.StartGenerationBatch(ctx, in)
				if e != nil {
					t.Fatal(e)
				}
				id = started.Batch.Targets[0].Generation.ID
				events, err = s.SubscribeGenerationBatch(ctx, started.Batch.ID, "")
			}
			if err != nil {
				t.Fatal(err)
			}
			pending := false
			terminals := 0
			for ev := range events {
				switch ev.Type {
				case EventActivity:
					if ev.Activity != "saving" {
						continue
					}
					pending = true
					stream.mu.Lock()
					closed := stream.closed
					stream.mu.Unlock()
					if !closed || !s.HasActiveGenerationBatch() {
						t.Fatal("pending save must own its conversation after releasing the stream")
					}
					if err = s.DeleteConversation(ctx, c.ID); err == nil {
						t.Fatal("deleted pending result")
					}
					st.blocked.Store(false)
				case EventFailed, EventStopped, EventCompleted:
					terminals++
					if !pending || ev.Type != tc.terminal {
						t.Fatalf("unexpected terminal event %q, pending=%v", ev.Type, pending)
					}
				}
			}
			if ctx.Err() != nil || !pending || terminals != 1 || upstream.streamCalls() != 1 {
				t.Fatalf("pending=%v terminals=%d calls=%d error=%v", pending, terminals, upstream.streamCalls(), ctx.Err())
			}
			view, err := st.LoadConversation(ctx, c.ID)
			if err != nil {
				t.Fatal(err)
			}
			g, err := st.GetGeneration(ctx, id)
			if err != nil || string(g.State) != string(tc.terminal) {
				t.Fatalf("state=%s err=%v", g.State, err)
			}
			if tc.terminal == EventCompleted {
				if len(view.Messages) != 2 || view.Messages[1].Body != "Body" || view.Messages[1].Reasoning != "Reason" || g.Metrics == nil {
					t.Fatal("missing frozen result")
				}
			} else if len(view.Messages) != 1 {
				t.Fatal("partial text persisted")
			}
			if err = s.ClearChatData(ctx); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestGenerationSaveSurvivesShutdownAndRestart(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	path := filepath.Join(t.TempDir(), "cove.sqlite")
	db, err := persistence.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	st := &failedGenerationWrites{SQLiteStore: db}
	st.blocked.Store(true)
	c, err := st.CreateConversation(ctx, "Test")
	if err != nil {
		t.Fatal(err)
	}
	upstream := &fakeProvider{stream: &fakeStream{events: []provider.Event{
		{Type: provider.EventStarted},
		{Type: provider.EventDelta, Delta: "Final answer", ReasoningDelta: "Reason"},
		{Type: provider.EventCompleted},
	}}}
	s := NewService(st, fakeProviderProfiles("one"), upstream)
	defer s.ShutdownGenerations()
	in := SendInput{ConversationID: c.ID, ClientRequestID: "one", ProviderID: "one", ModelID: "model", Body: "Question"}
	started, err := s.StartGenerationBatch(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	id := started.Batch.Targets[0].Generation.ID
	events, err := s.SubscribeGenerationBatch(ctx, started.Batch.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	for event := range events {
		if event.Type == EventActivity && event.Activity == "saving" {
			break
		}
	}
	if ctx.Err() != nil || !s.HasActiveGenerationBatch() || s.ActiveModelSetInUse() {
		t.Fatal("only the conversation should remain reserved during a delayed save", ctx.Err())
	}
	if _, err = s.CancelGeneration(ctx, id); !errors.Is(err, ErrGenerationSavePending) {
		t.Fatal("late stop replaced a completed answer", err)
	}
	if err = s.ClearChatData(ctx); !errors.Is(err, ErrGenerationSavePending) {
		t.Fatal("history clear did not preserve the pending save", err)
	}
	replay, err := s.StartGenerationBatch(ctx, in)
	if err != nil || replay.Batch.ID != started.Batch.ID || upstream.streamCalls() != 1 {
		t.Fatal("repeated command lost the pending batch", err)
	}
	s.ShutdownGenerations()
	if s.HasActiveGenerationBatch() {
		t.Fatal("pending worker survived shutdown")
	}
	if _, err = s.StartGenerationBatch(ctx, in); !errors.Is(err, context.Canceled) {
		t.Fatal("generation admission remained open after shutdown", err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}

	journal := path + ".pending"
	info, err := os.Stat(filepath.Join(journal, id+".json"))
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("missing private journal entry", err)
	}
	data, err := os.ReadFile(filepath.Join(journal, id+".json"))
	if err != nil || bytes.Contains(data, []byte(in.Body)) || bytes.Contains(data, []byte("test-key")) {
		t.Fatal("recovery file must contain only the outcome", err)
	}
	reopened, err := persistence.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	for range 2 {
		if err = reopened.RecoverInterruptedGenerations(ctx); err != nil {
			t.Fatal(err)
		}
	}
	batch, err := reopened.GetGenerationBatch(ctx, started.Batch.ID)
	if err != nil || batch.State != persistence.GenerationBatchCompleted || batch.SelectedGenerationID != id {
		t.Fatal("recovery lost the target selection", err)
	}
	view, err := reopened.LoadConversation(ctx, c.ID)
	if err != nil || len(view.Messages) != 2 || view.Messages[1].Body != "Final answer" || view.Messages[1].Reasoning != "Reason" {
		t.Fatal("missing or duplicated answer after recovery", err)
	}
	if entries, err := os.ReadDir(journal); err != nil || len(entries) != 0 {
		t.Fatal("journal retained a completed answer", err)
	}
}

func TestGenerationStopStillCancelsOtherTargetsWhileSaving(t *testing.T) {
	for _, operation := range []string{"stop batch", "delete conversation", "clear chat data"} {
		t.Run(operation, func(t *testing.T) { testGenerationStopWhileSaving(t, operation) })
	}
}

func testGenerationStopWhileSaving(t *testing.T, operation string) {
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	db, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	st := &failedGenerationWrites{SQLiteStore: db}
	st.blocked.Store(true)
	if err := st.UpdateSettings(ctx, persistence.Settings{
		Theme: "system", Locale: "system", ActiveModelSet: []persistence.ActiveModelTarget{
			{ProviderID: "one", ModelID: "first"},
			{ProviderID: "two", ModelID: "second"},
			{ProviderID: "three", ModelID: "third"},
		},
	}); err != nil {
		t.Fatal(err)
	}
	c, err := st.CreateConversation(ctx, "Comparison")
	if err != nil {
		t.Fatal(err)
	}
	upstream := &modelStreamsProvider{streams: map[string][]provider.CompletionStream{
		"first":  {&fakeStream{events: []provider.Event{{Type: provider.EventDelta, Delta: "A"}, {Type: provider.EventCompleted}}}},
		"second": {&blockingStream{}},
		"third":  {&blockingStream{}},
	}}
	s := NewServiceWithSettings(st, fakeProviderProfiles("one", "two", "three"), upstream, st)
	defer s.ShutdownGenerations()
	started, err := s.StartGenerationBatch(ctx, SendInput{ConversationID: c.ID, ClientRequestID: "compare", Body: "Question"})
	if err != nil {
		t.Fatal(err)
	}
	events, err := s.SubscribeGenerationBatch(ctx, started.Batch.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	for event := range events {
		if event.Type == EventActivity && event.Activity == "saving" {
			break
		}
	}
	switch operation {
	case "stop batch":
		_, err = s.CancelGenerationBatch(ctx, started.Batch.ID)
	case "delete conversation":
		err = s.DeleteConversation(ctx, c.ID)
	case "clear chat data":
		err = s.ClearChatData(ctx)
	}
	if !errors.Is(err, ErrGenerationSavePending) {
		t.Fatal("stop did not preserve the pending answer", err)
	}
	for _, worker := range s.conversationWorkers(c.ID) {
		select {
		case <-worker.savePending:
		default:
			t.Fatal("stop left a provider running while another target was saving")
		}
	}
	st.blocked.Store(false)
	for range events {
	}
	batch, err := st.GetGenerationBatch(ctx, started.Batch.ID)
	if err != nil || len(batch.Targets) != 3 || batch.Targets[0].Generation.State != persistence.GenerationCompleted {
		t.Fatal("failed to preserve the completed target", err)
	}
	for _, target := range batch.Targets[1:] {
		if target.Generation.State != persistence.GenerationStopped {
			t.Fatal("another target continued generating after cancellation")
		}
	}
}

func TestProjectDeletionStopsAllConversationsWhenSavesArePending(t *testing.T) {
	ctx := t.Context()
	db, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	s := NewService(db, nil, nil)
	p, err := db.SaveProject(ctx, "", persistence.ProjectInput{Name: "Pending saves"})
	if err != nil {
		t.Fatal(err)
	}
	stopped := 0
	for range 2 {
		c, err := db.CreateProjectConversation(ctx, "", p.ID, "")
		if err != nil {
			t.Fatal(err)
		}
		worker := newActiveGeneration(persistence.Generation{ConversationID: c.ID}, func() { stopped++ }, false)
		close(worker.savePending)
		s.active[c.ID] = worker
	}
	err = s.DeleteProject(ctx, p.ID, p.Revision, true, projectDeletionToken(t, db, p.ID), "")
	if !errors.Is(err, ErrGenerationSavePending) || stopped != 2 {
		t.Fatalf("expected both conversations to stop before refusing deletion, stopped %d, error %v", stopped, err)
	}
	if items, err := db.ListProjectConversations(ctx, false, p.ID); err != nil || len(items) != 2 {
		t.Fatal("pending writes must preserve project history", err)
	}
}
