package appruntime

import (
	"errors"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/healthsync"
)

// One foreground receiver per approved view. Neither the session identity
// nor the copy is taken from the phone or Mini App.
type PhoneTransfer struct {
	manager *healthsync.Manager
	session healthsync.Session
}

func (s *Service) StartPhoneTransfer(c PhoneCopy, paired bool) (*PhoneTransfer, healthsync.Pairing, error) {
	s.Store.Changes.Lock()
	defer s.Store.Changes.Unlock()
	row, err := s.Store.Instance(c.ID)
	if err != nil || row.CloudEnabled || !c.CanReceive || !s.PhoneCopyValid(c) {
		return nil, healthsync.Pairing{}, errors.New("transfer not available")
	}
	t := &PhoneTransfer{&s.transfers, healthsync.Session{Owner: "phone:" + uuid.NewString(), Instance: c.ID, Request: uuid.NewString(), Generation: c.Generation, Revision: c.Revision}}
	start := t.manager.Start
	if paired {
		start = t.manager.StartPaired
	}
	pairing, err := start(t.session, s.Store.TransferIdentityPath())
	if err != nil {
		return nil, healthsync.Pairing{}, err
	}
	return t, pairing, nil
}

func (t *PhoneTransfer) Status() (healthsync.Progress, error) {
	return t.manager.Status(t.session)
}

func (t *PhoneTransfer) Finish(receipt uint64) (healthsync.Summary, error) {
	return t.manager.Finish(t.session, receipt > 0, receipt)
}
