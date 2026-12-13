package localsecurity

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"testing"
	"time"
)

func TestExtensionThreadsFollowPairing(t *testing.T) {
	access := NewExtensionAccess(nil)
	create := func() (string, error) { return "chrome", nil }
	code, _ := access.IssueCode()
	token, _ := access.Redeem(code, create)
	grant, ok := access.Authorize(token)
	if !ok || access.OwnsThread(grant, "desktop") {
		t.Fatal("unexpected thread access")
	}
	id, err := access.NewThread(grant, func() (string, error) { return "reading", nil })
	if err != nil || !access.OwnsThread(grant, id) {
		t.Fatal("missing new chat")
	}
	access.Revoke()
	if access.OwnsThread(grant, id) {
		t.Fatal("revoked thread survived")
	}
	if _, err = access.NewThread(grant, create); err == nil {
		t.Fatal("revoked grant created chat")
	}
}

type testGrantStore struct {
	data      []byte
	removeErr error
}

func (s *testGrantStore) Load() ([]byte, error)  { return s.data, nil }
func (s *testGrantStore) Save(data []byte) error { s.data = data; return nil }

func (s *testGrantStore) Clear(revoked []byte) error {
	if len(revoked) > 0 {
		s.data = revoked
	}
	if s.removeErr != nil {
		return s.removeErr
	}
	s.data = nil
	return nil
}

func TestRememberedGrant(t *testing.T) {
	now := time.Now()
	store := &testGrantStore{}
	open := func() *ExtensionAccess {
		return NewExtensionAccess(func() time.Time { return now }).WithStorage(store, 47123)
	}
	a := open()
	code, _ := a.IssueCode()
	token, err := a.Pair(code, true, func() (string, error) { return "chrome", nil })
	if err != nil || bytes.Contains(store.data, []byte(token)) {
		t.Fatal("invalid grant storage")
	}
	grant, _ := a.Authorize(token)
	if _, err := a.NewThread(grant, func() (string, error) { return "article", nil }); err != nil {
		t.Fatal(err)
	}
	b := open()
	grant, ok := b.Authorize(token)
	if !ok || !b.OwnsThread(grant, "article") {
		t.Fatal("missing restored scope")
	}
	nonce := make([]byte, 32)
	digest := sha256.Sum256([]byte(token))
	mac := hmac.New(sha256.New, digest[:])
	mac.Write(nonce)
	if !hmac.Equal(mac.Sum(nil), b.Proof(nonce)) {
		t.Fatal("wrong proof")
	}
	now = now.Add(12 * time.Hour)
	if _, ok := open().Authorize(token); ok || b.Proof(nonce) != nil {
		t.Fatal("expired grant")
	}
	now = now.Add(-12 * time.Hour)
	code, _ = b.IssueCode()
	token, _ = b.Pair(code, true, func() (string, error) { return "chrome2", nil })
	if err := b.Revoke(); err != nil {
		t.Fatal(err)
	}
	if _, ok := open().Authorize(token); ok {
		t.Fatal("restored after revocation")
	}
	code, _ = b.IssueCode()
	token, _ = b.Redeem(code, func() (string, error) { return "ordinary", nil })
	if _, ok := open().Authorize(token); ok {
		t.Fatal("default pairing persisted")
	}
}
