package chat

import (
	"context"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

// WithLibraryChange coordinates memory invalidation and recording writes with
// admission and ClearChatData. A queued save must not undo a completed clear.
func (s *Service) WithLibraryChange(write func() (changedMemoryID string, err error)) error {
	epoch := s.libraryEpoch.Load()
	s.startMu.Lock()
	defer s.startMu.Unlock()
	if epoch != s.libraryEpoch.Load() {
		return ErrHistoryUnavailable
	}
	id, err := write()
	if err == nil && id != "" {
		s.invalidateMemory(id)
	}
	return err
}

func (s *Service) MemorySimilarities(ctx context.Context, texts []string) (string, []float64) {
	models, _ := s.LocalModels()
	var model string
	for _, m := range models {
		if m.Role == "embedding" && m.State == "installed" && m.RuntimeReady {
			model = m.ID
			if model == localmodels.MultilingualEmbeddingID {
				break
			}
		}
	}
	if model != "" && s.retrieval != nil {
		if engine, e := s.retrieval.WithModel(model); e == nil {
			if scores, e := engine.Similarities(ctx, texts); e == nil {
				return model, scores
			}
		}
	}
	return "", nil
}
