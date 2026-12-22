package chat

import (
	"context"
	"errors"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func (s *Service) libraryStore() (persistence.LibraryStore, error) {
	store, ok := s.store.(persistence.LibraryStore)
	if !ok {
		return nil, errors.New("library unavailable")
	}
	return store, nil
}

func (s *Service) Library(ctx context.Context, project, kind string) ([]persistence.LibraryItem, error) {
	store, err := s.libraryStore()
	if err != nil {
		return nil, err
	}
	return store.Library(ctx, project, kind)
}

func (s *Service) CanvasVersions(ctx context.Context, id string) ([]persistence.CanvasVersion, error) {
	store, err := s.libraryStore()
	if err != nil {
		return nil, err
	}
	return store.CanvasVersions(ctx, id)
}

func (s *Service) SaveLibraryItem(ctx context.Context, v persistence.LibraryItem) (persistence.LibraryItem, error) {
	store, err := s.libraryStore()
	if err != nil {
		return persistence.LibraryItem{}, err
	}
	s.startMu.Lock()
	defer s.startMu.Unlock()
	saved, err := store.SaveLibraryItem(ctx, v)
	if err == nil && saved.Kind == "memory" {
		s.invalidateMemory(saved.ID)
	}
	return saved, err
}

func (s *Service) DeleteLibraryItem(ctx context.Context, id string, revision int64) error {
	store, err := s.libraryStore()
	if err != nil {
		return err
	}
	s.startMu.Lock()
	defer s.startMu.Unlock()
	if err := store.DeleteLibraryItem(ctx, id, revision); err != nil {
		return err
	}
	s.invalidateMemory(id)
	return nil
}
