package chat

import (
	"context"
	"database/sql"
	"errors"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

var ErrGenerationRequestConflict = errors.New("this request ID belongs to a different conversation or target")

func newActiveGeneration(g persistence.Generation, cancel context.CancelFunc, usesActiveSet bool) *activeGeneration {
	worker := &activeGeneration{
		conversationID: g.ConversationID, usesActiveSet: usesActiveSet,
		cancel: cancel, done: make(chan struct{}), savePending: make(chan struct{}),
	}
	if g.Snapshot.ProviderKind == provider.KindLocal {
		worker.localModelID = g.Snapshot.ModelID
	}
	return worker
}

// HasActiveGenerationBatch is an aggregate for the Launcher and maintenance.
// It must not decide whether unrelated model work can start.
func (s *Service) HasActiveGenerationBatch() bool {
	if s.debateBusy() || s.appTaskBusy() || s.exchanges.uses("") {
		return true
	}
	s.activeMu.Lock()
	defer s.activeMu.Unlock()
	return len(s.active) > 0 || len(s.secureActive) > 0
}

// Phone and extension requests with pinned models do not use desktop selection.
func (s *Service) ActiveModelSetInUse() bool {
	s.activeMu.Lock()
	defer s.activeMu.Unlock()
	for _, worker := range s.active {
		if worker.usesActiveSet {
			return true
		}
	}
	return len(s.secureActive) > 0
}

// Include queued users of a model before they acquire the inference lease.
// An empty id asks whether any local model is in use by foreground work.
func (s *Service) localModelInUse(id string) bool {
	if s.debateUsesLocalModel(id) || s.appUsesLocalModel(id) || s.exchanges.uses(id) {
		return true
	}
	s.activeMu.Lock()
	defer s.activeMu.Unlock()
	for _, worker := range s.active {
		if worker.localModelID != "" && (id == "" || worker.localModelID == id) {
			return true
		}
	}
	return false
}

func (s *Service) requireConversationIdle(ctx context.Context, conversationID string) error {
	active, err := s.generationInProgress(ctx, conversationID)
	if active {
		return ErrGenerationBatchInProgress
	}
	return err
}

// An empty conversation ID selects all workers for Clear Chat Data. Browser
// generations have a watchdog instead of a Go worker and use a nil value.
func (s *Service) conversationWorkers(conversationID string) map[string]*activeGeneration {
	s.activeMu.Lock()
	workers := make(map[string]*activeGeneration)
	for id, worker := range s.active {
		if conversationID == "" || worker.conversationID == conversationID {
			workers[id] = worker
		}
	}
	for id, worker := range s.secureActive {
		if conversationID == "" || worker.conversationID == conversationID {
			workers[id] = nil
		}
	}
	s.activeMu.Unlock()
	return workers
}

// Callers hold startMu through admission. Only the owning conversation must
// wait for a worker whose terminal state was persisted just before cleanup.
func (s *Service) generationInProgress(ctx context.Context, conversationID string) (bool, error) {
	for id, worker := range s.conversationWorkers(conversationID) {
		generation, err := s.store.GetGeneration(ctx, id)
		if err != nil {
			return false, err
		}
		if !isTerminal(generation.State) {
			return true, nil
		}
		if worker != nil {
			if err := s.waitGeneration(ctx, worker); err != nil {
				return false, err
			}
		}
	}
	return false, nil
}

func (service *Service) checkSingleStart(ctx context.Context, input SendInput) (persistence.Generation, error) {
	if service.generationsClosed() {
		return persistence.Generation{}, context.Canceled
	}
	if err := service.checkPhoneLease(input); err != nil {
		return persistence.Generation{}, err
	}
	if existing, err := service.store.GetGenerationByClientRequestID(ctx, input.ClientRequestID); err == nil {
		if existing.ConversationID != input.ConversationID || existing.GenerationBatchID != "" {
			return persistence.Generation{}, ErrGenerationRequestConflict
		}
		return existing, nil
	} else if !errors.Is(err, sql.ErrNoRows) {
		return persistence.Generation{}, err
	}
	activeGenerationExists, err := service.generationInProgress(ctx, input.ConversationID)
	if err != nil {
		return persistence.Generation{}, err
	}
	if activeGenerationExists {
		return persistence.Generation{}, ErrGenerationInProgress
	}
	// The legacy single-generation path cannot save a local-only Batch or
	// snapshot project context. Protected chats must use batch admission.
	if private, err := service.projectRequiresLocal(ctx, input.ConversationID, nil); err != nil {
		return persistence.Generation{}, err
	} else if private {
		return persistence.Generation{}, ErrPrivateProject
	}
	return persistence.Generation{}, nil
}
