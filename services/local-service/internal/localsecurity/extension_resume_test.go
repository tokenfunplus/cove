package localsecurity

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func rememberTestGrant(t *testing.T, a *ExtensionAccess) string {
	t.Helper()
	code, err := a.IssueCode()
	if err != nil {
		t.Fatal(err)
	}
	token, err := a.Pair(code, true, func() (string, error) { return "chrome-scope", nil })
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func TestRememberedGrantRequiresOriginalListener(t *testing.T) {
	store := &testGrantStore{}
	a := NewExtensionAccess(nil).WithStorage(store, 47123)
	token := rememberTestGrant(t, a)
	var saved savedGrant
	if err := json.Unmarshal(store.data, &saved); err != nil || saved.Port != 47123 {
		t.Fatal("missing bound port")
	}
	for _, tc := range []struct {
		name                    string
		savedPort, listenerPort int
	}{
		{"recovery", 47123, 47124}, {"legacy", 0, 47123}, {"unknown listener", 47123, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			saved.Port = tc.savedPort
			data, err := json.Marshal(saved)
			if err != nil {
				t.Fatal(err)
			}
			b := NewExtensionAccess(nil).WithStorage(&testGrantStore{data: data}, tc.listenerPort)
			if _, ok := b.Authorize(token); ok || b.Proof(make([]byte, 32)) != nil {
				t.Fatal("grant accepted on unbound or different listener")
			}
		})
	}
}

func TestExtensionDisconnectRetryIsCleanupOnly(t *testing.T) {
	now := time.Now()
	store := &testGrantStore{}
	open := func() *ExtensionAccess {
		return NewExtensionAccess(func() time.Time { return now }).WithStorage(store, 47123)
	}
	a := open()
	token := rememberTestGrant(t, a)
	grant, _ := a.Authorize(token)
	view, err := a.OpenApp(grant, ExtensionAppView{CopyID: "copy"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = a.NewThread(grant, func() (string, error) { return "existing-thread", nil }); err != nil {
		t.Fatal(err)
	}
	store.removeErr = errors.New("temporary removal failure")
	if err := a.Disconnect(token); !errors.Is(err, store.removeErr) {
		t.Fatal("cleanup failure not reported")
	}
	if !errors.Is(grant.Context.Err(), context.Canceled) || a.OwnsThread(grant, "existing-thread") {
		t.Fatal("old scope survived revoke")
	}
	if _, ok := a.AppView(grant, view, "copy"); ok {
		t.Fatal("old app view survived revoke")
	}
	if bytes.Contains(store.data, []byte(token)) || bytes.Contains(store.data, []byte("chrome-scope")) || bytes.Contains(store.data, []byte("existing-thread")) {
		t.Fatal("cleanup retained a credential or conversation")
	}
	for _, b := range []*ExtensionAccess{a, open()} {
		if _, ok := b.Authorize(token); ok {
			t.Fatal("pending cleanup restored access")
		}
		if b.Proof(make([]byte, 32)) == nil {
			t.Fatal("Chrome cannot verify endpoint for DELETE retry")
		}
		if err := b.Disconnect("unrelated"); !errors.Is(err, ErrExtensionGrantExpired) {
			t.Fatal("unrelated credential allowed cleanup")
		}
		if err := b.Disconnect(token); !errors.Is(err, store.removeErr) {
			t.Fatal("cleanup could not be retried")
		}
	}
	b := open()
	code, err := b.IssueCode()
	if err != nil {
		t.Fatal(err)
	}
	store.removeErr = nil
	if err = b.Disconnect(token); err != nil || len(store.data) > 0 || b.Proof(make([]byte, 32)) != nil {
		t.Fatal("cleanup retry failed")
	}
	replacement, err := b.Pair(code, true, func() (string, error) { return "replacement", nil })
	if err != nil {
		t.Fatal("cleanup invalidated a newer pairing code")
	}
	if err = b.Disconnect(token); !errors.Is(err, ErrExtensionGrantExpired) {
		t.Fatal("stale cleanup accepted")
	}
	if _, ok := open().Authorize(replacement); !ok {
		t.Fatal("replacement was lost")
	}
}

func TestExtensionCleanupExpiresAndCannotMove(t *testing.T) {
	now := time.Now()
	store := &testGrantStore{}
	clock := func() time.Time { return now }
	a := NewExtensionAccess(clock).WithStorage(store, 47123)
	token := rememberTestGrant(t, a)
	store.removeErr = errors.New("busy")
	if err := a.Revoke(); err == nil {
		t.Fatal("missing cleanup error")
	}
	other := NewExtensionAccess(clock).WithStorage(store, 47124)
	if other.Proof(make([]byte, 32)) != nil {
		t.Fatal("cleanup proof moved across listeners")
	}
	now = now.Add(extensionGrantTTL)
	if a.Proof(make([]byte, 32)) != nil || !errors.Is(a.Disconnect(token), ErrExtensionGrantExpired) {
		t.Fatal("expired cleanup credential accepted")
	}
	store.removeErr = nil
	if err := a.Revoke(); err != nil || len(store.data) != 0 {
		t.Fatal("settings retry failed")
	}
}
