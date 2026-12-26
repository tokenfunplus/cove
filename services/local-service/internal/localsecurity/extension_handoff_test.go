package localsecurity

import (
	"testing"
	"time"
)

func TestExtensionHandoffLifetimeAndIsolation(t *testing.T) {
	now := time.Now()
	access := NewExtensionAccess(func() time.Time { return now })
	code, _ := access.IssueCode()
	token, _ := access.Redeem(code, func() (string, error) { return "chrome", nil })
	grant, ok := access.Authorize(token)
	if !ok {
		t.Fatal("missing grant")
	}
	task := ExtensionHandoff{Kind: "task", ConversationID: "chrome", Text: "reviewed"}
	if _, ok := access.StageHandoff(grant, ExtensionHandoff{Kind: "conversation", ConversationID: "desktop"}); ok {
		t.Fatal("staged an unrelated destination")
	}
	stage := func() string {
		t.Helper()
		id, ok := access.StageHandoff(grant, task)
		if !ok {
			t.Fatal("task was not staged")
		}
		return id
	}
	first := stage()
	for range maxExtensionHandoffs {
		now = now.Add(time.Second)
		stage()
	}
	if _, _, ok := access.OpenHandoff(first, "session"); ok {
		t.Fatal("oldest handoff survived eviction")
	}
	for _, action := range []string{"expire", "revoke"} {
		unclaimed := stage()
		if _, _, ok := access.OpenHandoff(stage(), "session"); !ok {
			t.Fatal("could not bind task to Browser Session")
		}
		if action == "expire" {
			now = now.Add(extensionHandoffTTL)
		} else if err := access.Revoke(); err != nil {
			t.Fatal(err)
		}
		if _, _, ok := access.OpenHandoff(unclaimed, "session"); ok {
			t.Fatalf("a link survived %s", action)
		}
		if _, ok := access.ClaimTask("session"); ok {
			t.Fatalf("a bound task survived %s", action)
		}
	}
	if _, ok := access.StageHandoff(grant, task); ok {
		t.Fatal("revoked grant staged another task")
	}
}
