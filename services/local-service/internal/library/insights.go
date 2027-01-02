package library

import (
	"context"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func (s *Service) BranchLinks(ctx context.Context) ([]persistence.BranchLink, error) {
	return s.store.BranchLinks(ctx)
}

func (s *Service) UsageReport(ctx context.Context) (persistence.UsageReport, error) {
	return s.store.UsageReport(ctx, time.Now())
}
