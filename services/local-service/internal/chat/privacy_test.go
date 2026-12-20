package chat

import (
	"errors"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
	"strings"
	"testing"
)

func TestSharingScope(t *testing.T) {
	root := t.TempDir()
	p, e := OpenPrivacy(root)
	if e != nil {
		t.Fatal(e)
	}
	project := &persistence.ProjectContext{ProjectExpectation: persistence.ProjectExpectation{ProjectID: "one"}}
	models := []provider.Profile{{ID: "p", Kind: "custom", Endpoint: "https://one.example/v1"}}
	check := func(sess, token, body string) error {
		return p.check(WithApproval(t.Context(), sess, token), "request", project, models, []provider.ProviderMessage{{Content: body}}, false)
	}
	ask := func(err error) string {
		t.Helper()
		var r *ReviewRequired
		if !errors.As(err, &r) || strings.Contains(r.Prompt, "test@example.com") {
			t.Fatal("expected private prompt", err)
		}
		return r.Token
	}
	a := ask(check("a", "", "hi"))
	ask(check("b", a, "hi"))
	b := ask(check("a", "", "hi"))
	if e = check("a", b, "hi"); e != nil {
		t.Fatal(e)
	}
	if e = check("a", "", "hi"); e != nil {
		t.Fatal(e)
	}
	c := ask(check("a", "", "test@example.com"))
	ask(check("a", c, "test@example.com changed"))
	models[0].Endpoint = "https://two.example/v1"
	ask(check("a", "", "hi"))
	if e = p.SetLocal("one", true); e != nil {
		t.Fatal(e)
	}
	p, e = OpenPrivacy(root)
	if e != nil {
		t.Fatal(e)
	}
	if !errors.Is(check("a", "", "hi"), ErrPrivateProject) {
		t.Fatal("expected durable local-only block")
	}
	models[0].Kind = provider.KindLocal
	if e = check("a", "", "hi"); e != nil {
		t.Fatal(e)
	}
}
