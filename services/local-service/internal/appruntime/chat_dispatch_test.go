package appruntime

import (
	"errors"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestReviewedChatDispatchOrdersGrantChanges(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := New(store, nil, nil, nil)
	preview, err := s.Preview("owner", fixturePackage(t, "1.0.0"))
	if err != nil {
		t.Fatal(err)
	}
	app, err := s.Install(t.Context(), "owner", preview.ID, "", "Notes", []string{"chat.attach"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	// A disappearing window must not block a later grant withdrawal.
	abandoned, err := s.BeginChatDispatch(app.ID, app.Generation, app.Revision)
	if err != nil {
		t.Fatal(err)
	}
	released := make(chan struct{})
	go func() {
		s.LockCopyChange(app.ID)
		s.Store.Changes.Unlock()
		close(released)
	}()
	select {
	case <-released:
	case <-time.After(ChatDispatchWindow + time.Second):
		t.Fatal("abandoned delivery blocked a settings change")
	}
	id, err := s.BeginChatDispatch(app.ID, app.Generation, app.Revision)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.BeginChatDispatch(app.ID, app.Generation, app.Revision); !errors.Is(err, ErrReviewChanged) {
		t.Fatal("two concurrent edits admitted")
	}
	s.EndChatDispatch(app.ID, abandoned)
	done := make(chan error, 1)
	go func() {
		_, err := s.Configure(app.ID, app.Revision, "Notes", true, nil, false, "", "", nil)
		done <- err
	}()
	select {
	case <-done:
		t.Fatal("permission changed during delivery")
	case <-time.After(30 * time.Millisecond):
	}
	s.EndChatDispatch(app.ID, id)
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("acknowledgement did not release settings change")
	}
	if _, err := s.BeginChatDispatch(app.ID, app.Generation, app.Revision); err == nil {
		t.Fatal("edit admitted after grant withdrawal")
	}
}
