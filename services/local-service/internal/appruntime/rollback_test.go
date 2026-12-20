package appruntime

import (
	"bytes"
	"encoding/json"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestTableInputRegistryRollback(t *testing.T) {
	for _, inputs := range []InputDeclarations{
		{{BrowserTable}},
		{{BrowserTable}, {BrowserSelection}},
		{{BrowserSelection}, {BrowserTable}},
	} {
		root := t.TempDir()
		open := func() *Service {
			t.Helper()
			store, err := persistence.OpenBrowserApps(root)
			if err != nil {
				t.Fatal(err)
			}
			return New(store, nil, nil, nil)
		}
		s := open()
		pkg := fixturePackage(t, "1.0.0")
		pkg.Manifest.Accepts = inputs
		raw, err := json.Marshal(pkg.Manifest)
		if err != nil {
			t.Fatal(err)
		}
		pkg.Files["manifest.json"] = raw
		pkg, err = FromFiles(pkg.Files)
		if err != nil {
			t.Fatal(err)
		}
		digest := pkg.Digest()
		preview, err := s.Preview("owner", pkg)
		if err != nil {
			t.Fatal(err)
		}
		app, err := s.Install(t.Context(), "owner", preview.ID, "", "Notes", nil, nil)
		if err != nil || !slices.Equal(app.Manifest.Accepts, inputs) {
			t.Fatalf("install: %v, %v", app.Manifest.Accepts, err)
		}
		if err := s.Store.Close(); err != nil {
			t.Fatal(err)
		}
		s = open()
		t.Cleanup(func() { s.Store.Close() })
		release, err := s.Store.Release(app.ReleaseID)
		var indexed Manifest
		if err != nil || decodeStrict(release.Manifest, &indexed) != nil || bytes.Contains(release.Manifest, []byte(BrowserTable)) {
			t.Fatalf("Beta 26 cannot read registry manifest: %v", err)
		}
		if len(indexed.Accepts) != len(inputs)-1 || (len(indexed.Accepts) == 1 && indexed.Accepts[0].Type != BrowserSelection) {
			t.Fatal("registry must preserve only the original selection input")
		}
		for range 2 {
			rows, err := s.List()
			if err != nil || len(rows) != 1 || !slices.Equal(rows[0].Manifest.Accepts, inputs) {
				t.Fatalf("direct declarations not restored: %v", err)
			}
		}
		stored, err := s.Package(app.ReleaseID)
		if err != nil || stored.Digest() != digest || release.Digest != digest || !bytes.Equal(stored.Files["manifest.json"], raw) {
			t.Fatalf("package changed: %v", err)
		}
	}
}

func TestUnreadableReleaseIsolatedFromInventory(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := New(store, nil, nil, nil)
	release, err := store.SaveRelease(persistence.BrowserRelease{
		Publisher: "example", App: "future", Version: "1.0.0",
		Manifest: json.RawMessage(`{"accepts":[{"type":"future.input/1"}]}`),
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	bad, err := store.Create(release.ID, "Future", nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Check(bad.ID, bad.Generation, ""); !errors.Is(err, errUnreadableManifest) {
		t.Fatalf("expected admission to reject the unreadable release, got %v", err)
	}
	preview, err := s.Preview("owner", fixturePackage(t, "1.0.0"))
	if err != nil {
		t.Fatal(err)
	}
	app, err := s.Install(t.Context(), "owner", preview.ID, "", "Notes", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	rows, err := s.List()
	if err != nil || len(rows) != 1 || rows[0].ID != app.ID {
		t.Fatalf("unrelated copy was hidden: %v", err)
	}
	s.catalog.expires = time.Now().Add(time.Hour)
	s.catalog.releases = []catalogVersion{{Publisher: "personal", App: "notes", Version: "1.1.0"}}
	updates, err := s.Updates(t.Context())
	if err != nil || len(updates) != 1 || updates[app.ID].Version != "1.1.0" {
		t.Fatalf("unrelated update was hidden: %v", err)
	}
}
