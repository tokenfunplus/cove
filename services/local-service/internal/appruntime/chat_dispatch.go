package appruntime

import (
	"time"

	"github.com/google/uuid"
)

// A chat edit crosses two local message queues after validation. Serialize
// that handoff with changes to this copy, never with the App's own handler.
// A closed or suspended window cannot reserve a copy indefinitely.
const ChatDispatchWindow = 2 * time.Second

type chatDispatch struct {
	id   string
	done chan struct{}
}

func (s *Service) BeginChatDispatch(copyID string, generation, revision uint64) (string, error) {
	s.Store.Changes.Lock()
	defer s.Store.Changes.Unlock()
	app, err := s.Check(copyID, generation, "chat.attach")
	if err != nil {
		return "", err
	}
	if app.Revision != revision {
		return "", ErrReviewChanged
	}
	pending := &chatDispatch{id: uuid.NewString(), done: make(chan struct{})}
	if _, busy := s.chatDispatches.LoadOrStore(copyID, pending); busy {
		return "", ErrReviewChanged
	}
	time.AfterFunc(ChatDispatchWindow, func() { s.EndChatDispatch(copyID, pending.id) })
	return pending.id, nil
}

// Late acknowledgements must never release a newer handoff.
func (s *Service) EndChatDispatch(copyID, id string) {
	value, ok := s.chatDispatches.Load(copyID)
	if !ok {
		return
	}
	pending := value.(*chatDispatch)
	if pending.id == id && s.chatDispatches.CompareAndDelete(copyID, pending) {
		close(pending.done)
	}
}

// LockCopyChange returns with Store.Changes locked. Wait outside the lock
// so unrelated copies and the dispatch acknowledgement can make progress.
func (s *Service) LockCopyChange(copyID string) {
	for {
		s.Store.Changes.Lock()
		value, pending := s.chatDispatches.Load(copyID)
		if !pending {
			return
		}
		s.Store.Changes.Unlock()
		<-value.(*chatDispatch).done
	}
}
