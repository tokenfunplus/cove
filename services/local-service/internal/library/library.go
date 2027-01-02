// Package library coordinates saved user material independently of generation.
package library

import (
	"context"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type Store interface {
	persistence.LibraryStore
	persistence.VisualStore
	persistence.StudioAudioStore
	BranchLinks(context.Context) ([]persistence.BranchLink, error)
	UsageReport(context.Context, time.Time) (persistence.UsageReport, error)
}

// Host owns prepared source lifetimes and access to the shared inference runtime.
type Host interface {
	WithLibraryChange(func() (string, error)) error
	MemorySimilarities(context.Context, []string) (string, []float64)
}

type Service struct {
	store Store
	host  Host
}

func New(store Store, host Host) *Service { return &Service{store: store, host: host} }

func (s *Service) Library(ctx context.Context, project, kind string) ([]persistence.LibraryItem, error) {
	return s.store.Library(ctx, project, kind)
}

func (s *Service) CanvasVersions(ctx context.Context, id string) ([]persistence.CanvasVersion, error) {
	return s.store.CanvasVersions(ctx, id)
}

func (s *Service) SaveLibraryItem(ctx context.Context, v persistence.LibraryItem) (persistence.LibraryItem, error) {
	var saved persistence.LibraryItem
	err := s.host.WithLibraryChange(func() (string, error) {
		var err error
		saved, err = s.store.SaveLibraryItem(ctx, v)
		if saved.Kind == "memory" {
			return saved.ID, err
		}
		return "", err
	})
	return saved, err
}

func (s *Service) DeleteLibraryItem(ctx context.Context, id string, revision int64) error {
	return s.host.WithLibraryChange(func() (string, error) {
		return id, s.store.DeleteLibraryItem(ctx, id, revision)
	})
}
