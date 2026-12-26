package appruntime

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	intent "github.com/tokenfunplus/cove-intent"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestSuggestionsFollowInstalledCopies(t *testing.T) {
	ctx := t.Context()
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := New(store, nil, nil, nil)
	pkg := fixturePackage(t, "1.0.0")
	m := pkg.Manifest
	m.Views = &Views{Panel: m.Entry}
	for _, bad := range [][]string{{" "}, {strings.Repeat("a", 161)}, make([]string, 13)} {
		m.Views.SuggestFor = bad
		pkg.Files["manifest.json"], _ = json.Marshal(m)
		if _, err := FromFiles(pkg.Files); err == nil {
			t.Fatal("accepted invalid examples")
		}
	}
	m.Views.SuggestFor = []string{"capture a journal entry"}
	pkg.Files["manifest.json"], _ = json.Marshal(m)
	pkg, err = FromFiles(pkg.Files)
	if err != nil {
		t.Fatal(err)
	}
	preview, err := s.Preview("owner", pkg)
	if err != nil {
		t.Fatal(err)
	}
	row, err := s.Install(ctx, "owner", preview.ID, "", "My log", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	got := s.SuggestionApps(ctx)
	if len(got) != 1 || got[0].Name != "My log" || got[0].ID != row.ID || !slices.Contains(got[0].Examples, "Notes") {
		t.Fatal("catalog missing installed copy")
	}
	matches := intent.Bundled().Rank(m.Views.SuggestFor[0], got, nil)
	if len(matches) != 1 || matches[0].ID != row.ID || matches[0].Kind != intent.App {
		t.Fatal("new example not recognized")
	}
	if _, err = s.Configure(row.ID, row.Revision, row.Name, false, nil, false, "", "", nil); err != nil {
		t.Fatal(err)
	}
	if len(s.SuggestionApps(ctx)) > 0 {
		t.Fatal("disabled copy was recommended")
	}
}

func TestLivePanelOptIn(t *testing.T) {
	pkg := fixturePackage(t, "1.0.0")
	m := pkg.Manifest
	for _, tc := range []struct {
		mode                       string
		accepts, capability, valid bool
	}{
		{"", true, false, true},
		{"edit", true, true, false},
		{"view", false, false, false},
		{"view", true, false, true},
		{"summary", true, false, false},
		{"summary", true, true, true},
	} {
		m.Views = &Views{Panel: m.Entry, Chat: tc.mode}
		m.Capabilities = []string{}
		if tc.accepts {
			m.Views.Accepts = []string{"text/plain"}
		}
		if tc.capability {
			m.Capabilities = []string{"chat.attach"}
		}
		pkg.Files["manifest.json"], _ = json.Marshal(m)
		got, err := FromFiles(pkg.Files)
		if (err == nil) != tc.valid || (err == nil && got.Manifest.Views.Chat != tc.mode) {
			t.Errorf("mode %+v: %v", tc, err)
		}
	}
}
