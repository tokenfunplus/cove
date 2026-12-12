package appruntime

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type feedTransport func(*http.Request) *http.Response

func (f feedTransport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req), nil }

func TestLibraryFeedStaysAnonymousAndDoesNotFollowLinks(t *testing.T) {
	for _, test := range []struct {
		status int
		body   string
		valid  bool
	}{
		{200, `{"format":1,"releases":[{"publisher":"personal","app":"notes","version":"2.0.0"}]}`, true},
		{200, `{"format":1,"releases":[{"publisher":"personal","app":"notes","version":"2"}]}`, false},
		{200, `{"format":2,"releases":[]}`, false},
		{200, strings.Repeat(" ", 2<<20) + `{"format":1,"releases":[]}`, false},
		{302, `{"format":1,"releases":[]}`, false},
	} {
		calls := 0
		_, err := fetchCatalog(t.Context(), feedTransport(func(req *http.Request) *http.Response {
			calls++
			if req.Method != "GET" || req.URL.String() != updatesURL || req.Body != nil || len(req.Header) != 0 {
				t.Fatal("unexpected update request")
			}
			return &http.Response{StatusCode: test.status, Header: http.Header{"Location": {"https://example.com/"}}, Body: io.NopCloser(strings.NewReader(test.body))}
		}))
		if (err == nil) != test.valid || calls != 1 {
			t.Fatalf("valid=%t calls=%d err=%v", test.valid, calls, err)
		}
	}
}

func TestLibraryStatusAndCompatibleUpdate(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := New(store, nil, nil, nil)
	ctx := t.Context()
	install := func(v, target string) Installed {
		preview, err := s.Preview("owner", fixturePackage(t, v))
		if err != nil {
			t.Fatal(err)
		}
		app, err := s.Install(ctx, "owner", preview.ID, target, "Notes", nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		return app
	}
	app := install("1.0.0", "")
	s.catalog.expires = time.Now().Add(time.Hour)
	s.catalog.releases = []catalogVersion{
		{Publisher: "personal", App: "notes", Version: "1.0.0", Features: []string{"Edit"}},
		{Publisher: "personal", App: "notes", Version: "1.10.0", Features: []string{"Edit", "Sync"}, Capabilities: []string{"files.open"}},
		{Publisher: "personal", App: "notes", Version: "1.9.0"},
		{Publisher: "personal", App: "notes", Version: "2.0.0", MinHost: "999.0.0"},
		{Publisher: "other", App: "notes", Version: "3.0.0"},
	}
	updates, err := s.Updates(ctx)
	u := updates[app.ID]
	if err != nil || len(updates) != 1 || u.From != "1.0.0" || u.Version != "1.10.0" || strings.Join(u.Features, ",") != "Sync" || strings.Join(u.Added, ",") != "files.open" || strings.Join(u.Removed, ",") != "chat.attach" {
		t.Fatalf("update mismatch: %#v %v", updates, err)
	}
	report := func(frame, state string) {
		if err := s.ReportActivity(app.ID, Activity{Frame: frame, Generation: app.Generation, State: state}); err != nil {
			t.Fatal(err)
		}
	}
	state := func() LibraryStatus {
		status, err := s.LibraryStatus(ctx)
		if err != nil {
			t.Fatal(err)
		}
		return status[app.ID]
	}
	report("tab", "ready")
	report("window", "approval")
	if got := state(); !got.Running || !got.Approval {
		t.Fatalf("missing window: %+v", got)
	}
	report("window", "closed")
	if got := state(); !got.Running || got.Approval {
		t.Fatalf("closed wrong frame: %+v", got)
	}
	s.activity.prune(time.Now().Add(2 * time.Minute))
	if state().Running {
		t.Fatal("expired lease remained active")
	}
	report("tab", "ready")
	next := install("1.10.0", app.ID)
	if err := s.ReportActivity(app.ID, Activity{Frame: "stale", Generation: app.Generation, State: "ready"}); !errors.Is(err, persistence.ErrAppGeneration) {
		t.Fatal("accepted old frame")
	}
	if got := state(); got.Running || !got.PendingUpgrade || got.Failed {
		t.Fatalf("bad pending state: %+v", got)
	}
	migrate := func(sql string) error {
		_, err := s.RPC(ctx, "owner", next.ID, Request{Method: "sql.migrate", Generation: next.Generation, Steps: [][]persistence.AppSQLStatement{{{SQL: sql}}}})
		return err
	}
	if migrate("INVALID SQL") == nil || !state().Failed {
		t.Fatal("missing failed migration")
	}
	if err := migrate("CREATE TABLE notes(text TEXT)"); err != nil || state().Failed || state().PendingUpgrade {
		t.Fatalf("retry failed: %v", err)
	}
	if updates, err := s.Updates(ctx); err != nil || len(updates) != 0 {
		t.Fatal("stale cached update after install")
	}
}
