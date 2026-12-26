package appruntime

import (
	"context"
	"errors"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type Activity struct {
	Frame      string `json:"frame"`
	Generation uint64 `json:"generation"`
	State      string `json:"state"`
}

type surface struct {
	id string
	Activity
	expires time.Time
}

type libraryActivity struct {
	sync.Mutex
	frames   map[string]surface
	failures map[string]uint64
}

// Keep failed upgrade migrations visible after the originating frame closes.
func (a *libraryActivity) recordFailure(id string, generation uint64) {
	a.Lock()
	defer a.Unlock()
	if a.failures == nil {
		a.failures = make(map[string]uint64)
	}
	a.failures[id] = generation
}

type LibraryNote struct {
	Generation uint64 `json:"generation"`
	Revision   uint64 `json:"revision"`
	Text       string `json:"text"`
}

func (s *Service) SetLibraryNote(id string, note LibraryNote) error {
	if utf8.RuneCountInString(note.Text) > 160 || strings.IndexFunc(note.Text, func(r rune) bool {
		return unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r)
	}) >= 0 {
		return errors.New("use a single line of up to 160 characters")
	}
	return s.Store.SetLibraryNote(id, note.Generation, note.Revision, strings.TrimSpace(note.Text))
}

type LibraryStatus struct {
	Note       string `json:"note,omitempty"`
	Generation uint64 `json:"generation,omitempty"`
	persistence.BrowserTaskCounts
	Running        bool `json:"running"`
	Approval       bool `json:"approval"`
	Failed         bool `json:"failed"`
	PendingUpgrade bool `json:"pendingUpgrade"`
}

// Only host frames publish leases. They carry no document or prompt content
// and cannot mark a database ready, admit work or grant a capability.
func (s *Service) ReportActivity(id string, in Activity) error {
	row, err := s.Store.Instance(id)
	if err != nil {
		return err
	}
	if in.Generation != row.Generation || !row.Enabled {
		return persistence.ErrAppGeneration
	}
	if len(in.Frame) == 0 || len(in.Frame) > 64 {
		return errors.New("invalid app frame")
	}
	switch in.State {
	case "ready", "approval", "failed", "closed":
	default:
		return errors.New("invalid app state")
	}
	a := &s.activity
	a.Lock()
	defer a.Unlock()
	if a.frames == nil {
		a.frames = make(map[string]surface)
	}
	now := time.Now()
	a.prune(now)
	key := id + ":" + in.Frame
	if in.State == "closed" {
		delete(a.frames, key)
		return nil
	}
	if _, ok := a.frames[key]; !ok && len(a.frames) >= 1024 {
		return errors.New("too many app frames")
	}
	a.frames[key] = surface{id, in, now.Add(75 * time.Second)}
	return nil
}
func (a *libraryActivity) prune(now time.Time) {
	for key, frame := range a.frames {
		if !frame.expires.After(now) {
			delete(a.frames, key)
		}
	}
}

func (s *Service) LibraryStatus(ctx context.Context) (map[string]LibraryStatus, error) {
	var counts map[string]persistence.BrowserTaskCounts
	if s.Tasks != nil {
		var err error
		if s.Chat != nil {
			counts, err = s.Chat.BrowserTaskCounts(ctx)
		} else {
			counts, err = s.Tasks.BrowserTaskCounts(ctx, "", "")
		}
		if err != nil {
			return nil, err
		}
	}
	rows := s.Store.List()
	result := make(map[string]LibraryStatus, len(rows))
	generations := make(map[string]uint64, len(rows))
	for _, row := range rows {
		result[row.ID] = LibraryStatus{Generation: row.Generation, Note: row.LibraryNote, BrowserTaskCounts: counts[row.ID], PendingUpgrade: row.PendingUpgrade}
		if row.Enabled {
			generations[row.ID] = row.Generation
		}
	}
	a := &s.activity
	a.Lock()
	defer a.Unlock()
	a.prune(time.Now())
	for id, generation := range a.failures {
		status := result[id]
		if generations[id] != generation || !status.PendingUpgrade {
			delete(a.failures, id)
			continue
		}
		status.Failed = true
		result[id] = status
	}
	for _, frame := range a.frames {
		if generations[frame.id] != frame.Generation {
			continue
		}
		status := result[frame.id]
		status.Running = status.Running || frame.State != "failed"
		status.Approval = status.Approval || frame.State == "approval"
		status.Failed = status.Failed || frame.State == "failed"
		result[frame.id] = status
	}
	return result, nil
}
