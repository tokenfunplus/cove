package library

import (
	"context"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

// SaveStudioAudio is called only for an explicit save after foreground review.
func (s *Service) SaveStudioAudio(ctx context.Context, in persistence.StudioAudioInput) (persistence.StudioAudioSummary, error) {
	var saved persistence.StudioAudioSummary
	err := s.host.WithLibraryChange(func() (string, error) {
		var err error
		saved, err = s.store.SaveStudioAudio(ctx, in)
		return "", err
	})
	return saved, err
}

func (s *Service) ListStudioAudio(ctx context.Context) ([]persistence.StudioAudioSummary, error) {
	return s.store.ListStudioAudio(ctx)
}

func (s *Service) ReadStudioAudio(ctx context.Context, id string) (persistence.StudioAudio, error) {
	return s.store.ReadStudioAudio(ctx, id)
}

func (s *Service) DeleteStudioAudio(ctx context.Context, id string) error {
	return s.host.WithLibraryChange(func() (string, error) { return "", s.store.DeleteStudioAudio(ctx, id) })
}
