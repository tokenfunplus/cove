// Package workspace owns shared preferences across Chat Surfaces.
package workspace

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type Store interface {
	GetSettings(context.Context) (persistence.Settings, error)
	EditSettings(context.Context, func(*persistence.Settings) error) (persistence.Settings, error)
}

// Admission serializes a change with registration of desktop generations.
type Admission func(change func(modelSetInUse bool) error) error

type Service struct {
	store Store
	admit Admission
}

func New(store Store, admit Admission) *Service {
	return &Service{store: store, admit: admit}
}

type Snapshot struct {
	persistence.Settings
	Revision string `json:"revision"`
}

// Only public preference values participate in optimistic concurrency. Restoring
// identical values is harmless. Legacy single-model columns are never exposed.
func snapshot(s persistence.Settings) (Snapshot, error) {
	b, err := json.Marshal(s)
	if err != nil {
		return Snapshot{}, err
	}
	digest := sha256.Sum256(b)
	return Snapshot{Settings: s, Revision: hex.EncodeToString(digest[:])}, nil
}

func (s *Service) Read(ctx context.Context) (Snapshot, error) {
	v, err := s.store.GetSettings(ctx)
	if err != nil {
		return Snapshot{}, err
	}
	return snapshot(v)
}

var ErrChanged = errors.New("workspace settings changed")
var ErrInUse = errors.New("active model set is in use")

// The outer pointer distinguishes an omitted parameter from an explicit reset.
type Patch struct {
	Revision                    string
	Theme, Locale, SystemPrompt *string
	ActiveModelSet              *[]persistence.ActiveModelTarget
	Temperature, TopP           **float64
	MaxTokens                   **int
}

func assign[T any](dst *T, src *T) {
	if src != nil {
		*dst = *src
	}
}

func (s *Service) Update(ctx context.Context, p Patch) (Snapshot, error) {
	var saved persistence.Settings
	err := s.admit(func(busy bool) error {
		var err error
		saved, err = s.store.EditSettings(ctx, func(current *persistence.Settings) error {
			old, err := snapshot(*current)
			if err != nil {
				return err
			}
			if old.Revision != p.Revision {
				return ErrChanged
			}
			if p.ActiveModelSet != nil && busy && !slices.Equal(*p.ActiveModelSet, current.ActiveModelSet) {
				return ErrInUse
			}
			assign(&current.Theme, p.Theme)
			assign(&current.Locale, p.Locale)
			assign(&current.SystemPrompt, p.SystemPrompt)
			assign(&current.ActiveModelSet, p.ActiveModelSet)
			assign(&current.Temperature, p.Temperature)
			assign(&current.TopP, p.TopP)
			assign(&current.MaxTokens, p.MaxTokens)
			return nil
		})
		return err
	})
	if err != nil {
		return Snapshot{}, err
	}
	return snapshot(saved)
}
