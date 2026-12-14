package appruntime

import (
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestUpdateUsesOnlyTheReviewedCopy(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := New(store, nil, nil, nil)
	preview := func(version string) Preview {
		t.Helper()
		p, err := s.Preview("owner", fixturePackage(t, version))
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	create := func() Installed {
		t.Helper()
		app, err := s.Install(t.Context(), "owner", preview("1.0.0").ID, "", "Notes", []string{"chat.attach"}, nil)
		if err != nil {
			t.Fatal(err)
		}
		return app
	}
	first, second := create(), create()
	update := preview("1.1.0")
	saved, err := s.Configure(first.ID, first.Revision, "Revised", true, nil, false, "", "", nil)
	if err != nil {
		t.Fatal(err)
	}
	// A second window reading the same ID must not refresh the first window's approval.
	if _, err := s.ReadPreview("owner", update.ID); err != nil {
		t.Fatal(err)
	}
	grant := []string{"chat.attach"}
	if _, err := s.Install(t.Context(), "owner", update.ID, first.ID, "", grant, nil); err != ErrReviewChanged {
		t.Fatal("an old review restored a revoked grant")
	}
	current, err := store.Instance(first.ID)
	if err != nil || current.Revision != saved.Revision || current.ReleaseID != first.ReleaseID ||
		len(current.Grants) != 0 || current.PreviousBackup != "" {
		t.Fatal("rejected update changed the installed copy")
	}
	third := create()
	if _, err := s.Install(t.Context(), "owner", update.ID, third.ID, "", grant, nil); err != ErrReviewChanged {
		t.Fatal("a copy created after review was eligible for update")
	}
	older := preview("1.2.0")
	updated, err := s.Install(t.Context(), "owner", update.ID, second.ID, "", grant, nil)
	if err != nil || updated.ID != second.ID || updated.PreviousReleaseID != second.ReleaseID {
		t.Fatalf("update of unchanged copy failed: %v", err)
	}
	if _, err := s.Install(t.Context(), "owner", older.ID, second.ID, "", grant, nil); err != ErrReviewChanged {
		t.Fatal("a newer package skipped review of an intervening upgrade")
	}
	retry, err := s.Install(t.Context(), "owner", preview("1.1.0").ID, first.ID, "", nil, nil)
	if err != nil || retry.Name != saved.Name || len(retry.Grants) != 0 {
		t.Fatalf("fresh review failed to preserve new settings: %v", err)
	}
}

func TestDiscardPreviewReleasesCapacityAfterTransfer(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := New(store, nil, nil, nil)
	pkg := fixturePackage(t, "1.0.0")
	for range 8 {
		if _, err := s.Preview("browser", pkg); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Preview("other", pkg); err == nil {
		t.Fatal("preview limit was not enforced")
	}
	for id := range s.previews {
		s.DiscardPreview("browser", id)
	}
	for range 9 {
		p, err := s.Preview("launcher", pkg)
		if err != nil {
			t.Fatal(err)
		}
		if !s.TransferPreview(p.ID, "launcher", "browser") {
			t.Fatal("transfer failed")
		}
		s.DiscardPreview("launcher", p.ID)
		if _, err := s.ReadPreview("browser", p.ID); err != nil {
			t.Fatal(err)
		}
		s.DiscardPreview("browser", p.ID)
		if _, err := s.Install(t.Context(), "browser", p.ID, "", "", nil, nil); err == nil {
			t.Fatal("discarded review installed")
		}
	}
}
