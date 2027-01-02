package chat

import (
	"context"
	"errors"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

var ErrGenerationSavePending = errors.New("a generation result is still being saved")

// One worker owns the attempt from admission through its terminal event.
// Inference has already released its stream. A stop can interrupt inference,
// but cannot replace a completed response while its write is being retried.
func (s *Service) settleGeneration(g persistence.Generation, result persistence.GenerationSettlement) {
	var delayed, staged, committed, closing bool
	delay := 50 * time.Millisecond
	for {
		if !committed {
			committed = s.saveGeneration(&result)
		}
		// An unsuccessful stage may still have renamed the file before a sync
		// failed. Confirm its removal before releasing ownership for history deletion.
		if committed && (!delayed || s.store.ClearGenerationSettlement(g.ID) == nil) {
			if delayed {
				s.activeMu.Lock()
				s.active[g.ID].savePending = nil
				s.activeMu.Unlock()
			}
			event := GenerationEvent{ErrorCode: result.ErrorCode, ErrorMessage: result.ErrorMessage}
			switch result.State {
			case persistence.GenerationCompleted:
				event.Type = EventCompleted
			case persistence.GenerationStopped:
				event.Type = EventStopped
			default:
				event.Type = EventFailed
			}
			s.emitGeneration(g, event)
			return
		}
		if !committed && !staged {
			staged = s.store.StageGenerationSettlement(context.Background(), result) == nil
		}
		if !delayed {
			s.activeMu.Lock()
			owner := s.active[g.ID]
			// The pending write fences only this conversation.
			owner.localModelID = ""
			owner.usesActiveSet = false
			close(owner.savePending)
			s.activeMu.Unlock()
			delayed = true
			s.emitGeneration(g, GenerationEvent{Type: EventActivity, Activity: "saving"})
		}
		if closing {
			return
		}
		select {
		case <-s.generationShutdown:
			// A journaled result is safe for the next launch. When neither
			// write has succeeded yet, give both one last bounded attempt.
			if staged || committed {
				return
			}
			closing = true
		case <-time.After(delay):
			delay = min(2*delay, 2*time.Second)
		}
	}
}

// Wait through terminal publication, but do not hold admission for a retry.
func (s *Service) waitGeneration(ctx context.Context, worker *activeGeneration) error {
	s.activeMu.Lock()
	pending := worker.savePending
	s.activeMu.Unlock()
	select {
	case <-worker.done:
		return nil
	case <-pending:
		return ErrGenerationSavePending
	case <-ctx.Done():
		return ctx.Err()
	}
}

// An interrupted commit may have succeeded. Read back its outcome before
// retrying the same idempotent write, without contacting the Provider again.
func (s *Service) saveGeneration(result *persistence.GenerationSettlement) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := result.Save(ctx, s.store); err == nil {
		return true
	}
	g, err := s.store.GetGeneration(ctx, result.GenerationID)
	if err != nil || !isTerminal(g.State) {
		return false
	}
	result.State = g.State
	result.ErrorCode = g.ErrorCode
	result.ErrorMessage = g.ErrorMessage
	return true
}

func (s *Service) finishGeneration(id string) {
	s.activeMu.Lock()
	defer s.activeMu.Unlock()
	active := s.active[id]
	active.cancel()
	close(active.done)
	delete(s.active, id)
}

func (s *Service) generationsClosed() bool {
	select {
	case <-s.generationShutdown:
		return true
	default:
		return false
	}
}

// ShutdownGenerations closes admission before draining ordinary workers. It
// also retires the browser timers before persistence is closed. A browser
// attempt without a receipt follows ordinary interrupted-at-launch recovery.
func (s *Service) ShutdownGenerations() {
	s.startMu.Lock()
	if !s.generationsClosed() {
		close(s.generationShutdown)
	}
	s.secureMu.Lock()
	s.activeMu.Lock()
	for id, timer := range s.secureActive {
		timer.Stop()
		delete(s.secureActive, id)
	}
	workers := make([]<-chan struct{}, 0, len(s.active))
	for _, worker := range s.active {
		worker.cancel()
		workers = append(workers, worker.done)
	}
	s.activeMu.Unlock()
	s.secureMu.Unlock()
	s.startMu.Unlock()
	for _, done := range workers {
		<-done
	}
}
