package library

import (
	"context"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func (s *Service) ListVisualApps(ctx context.Context) ([]persistence.VisualRecord, error) {
	return s.store.ListVisualApps(ctx)
}

func (s *Service) VisualRecord(ctx context.Context, id string, app bool) (persistence.VisualRecord, error) {
	return s.store.VisualRecord(ctx, id, app)
}

func (s *Service) SaveVisual(ctx context.Context, id string, app bool, in persistence.VisualInput) (persistence.VisualRecord, error) {
	return s.store.SaveVisual(ctx, id, app, in)
}

func (s *Service) DeleteVisual(ctx context.Context, id string, app bool, revision int64) error {
	return s.store.DeleteVisual(ctx, id, app, revision)
}
