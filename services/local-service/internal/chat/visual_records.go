package chat

import (
	"context"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func (s *Service) ListVisualApps(ctx context.Context) ([]persistence.VisualRecord, error) {
	if store, ok := s.store.(persistence.VisualStore); ok {
		return store.ListVisualApps(ctx)
	}
	return nil, persistence.ErrLibraryInput
}
func (s *Service) VisualRecord(ctx context.Context, id string, app bool) (persistence.VisualRecord, error) {
	if store, ok := s.store.(persistence.VisualStore); ok {
		return store.VisualRecord(ctx, id, app)
	}
	return persistence.VisualRecord{}, persistence.ErrLibraryInput
}
func (s *Service) SaveVisual(ctx context.Context, id string, app bool, in persistence.VisualInput) (persistence.VisualRecord, error) {
	if store, ok := s.store.(persistence.VisualStore); ok {
		return store.SaveVisual(ctx, id, app, in)
	}
	return persistence.VisualRecord{}, persistence.ErrLibraryInput
}
func (s *Service) DeleteVisual(ctx context.Context, id string, app bool, revision int64) error {
	if store, ok := s.store.(persistence.VisualStore); ok {
		return store.DeleteVisual(ctx, id, app, revision)
	}
	return persistence.ErrLibraryInput
}
