package chat

import (
	"context"
	"errors"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"time"
)

func (s *Service) BranchLinks(ctx context.Context) ([]persistence.BranchLink, error) {
	store, ok := s.store.(interface {
		BranchLinks(context.Context) ([]persistence.BranchLink, error)
	})
	if !ok {
		return nil, errors.New("branch index unavailable")
	}
	return store.BranchLinks(ctx)
}
func (s *Service) UsageReport(ctx context.Context) (persistence.UsageReport, error) {
	store, ok := s.store.(interface {
		UsageReport(context.Context, time.Time) (persistence.UsageReport, error)
	})
	if !ok {
		return persistence.UsageReport{}, errors.New("usage unavailable")
	}
	return store.UsageReport(ctx, time.Now())
}
