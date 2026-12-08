package localsecurity

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestExtensionAppViewScope(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	access := NewExtensionAccess(func() time.Time { return now })
	pair := func(id string) ExtensionGrant {
		t.Helper()
		code, err := access.IssueCode()
		if err != nil {
			t.Fatal(err)
		}
		token, err := access.Redeem(code, func() (string, error) { return id, nil })
		if err != nil {
			t.Fatal(err)
		}
		grant, ok := access.Authorize(token)
		if !ok {
			t.Fatal("expected a valid pairing")
		}
		return grant
	}

	grant := pair("first-conversation")
	scope := ExtensionAppView{CopyID: "selected-copy", Generation: 4, Revision: 7}
	token, err := access.OpenApp(grant, scope)
	if err != nil {
		t.Fatal(err)
	}
	if selected, ok := access.AppView(grant, token, scope.CopyID); !ok || selected.Generation != 4 || selected.Revision != 7 {
		t.Fatal("expected a view tied to the selected revision")
	}
	if _, ok := access.AppView(grant, token, "another-copy"); ok {
		t.Fatal("a view must not authorize a different copy")
	}
	now = now.Add(25 * time.Minute)
	if _, ok := access.AppView(grant, token, scope.CopyID); !ok {
		t.Fatal("a recently used view should stay active")
	}
	now = now.Add(31 * time.Minute)
	if _, ok := access.AppView(grant, token, scope.CopyID); ok {
		t.Fatal("an idle view must expire")
	}
	token, err = access.OpenApp(grant, scope)
	if err != nil {
		t.Fatal(err)
	}
	opened, ok := access.AppView(grant, token, scope.CopyID)
	if !ok {
		t.Fatal("Expected the new view to be active")
	}
	access.CloseApp(grant, token, scope.CopyID)
	if _, ok := access.AppView(grant, token, scope.CopyID); ok {
		t.Fatal("closing a view must revoke it")
	}
	if !errors.Is(opened.Context.Err(), context.Canceled) {
		t.Fatal("closing a view must cancel its lifetime")
	}
	token, err = access.OpenApp(grant, scope)
	if err != nil {
		t.Fatal(err)
	}
	replacement := pair("replacement-conversation")
	if _, ok := access.AppView(replacement, token, scope.CopyID); ok {
		t.Fatal("a view must not carry over to a replacement pairing")
	}
	if _, err := access.OpenApp(grant, scope); !errors.Is(err, ErrExtensionGrantExpired) {
		t.Fatal("the old grant must not open a new view")
	}
}
