package persistence

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"
)

func TestLibraryVersionsAndScope(t *testing.T) {
	ctx := context.Background()
	s := projectTestStore(t)
	p, err := s.SaveProject(ctx, "", ProjectInput{Name: "Local"})
	if err != nil {
		t.Fatal(err)
	}
	m, err := s.SaveLibraryItem(ctx, LibraryItem{Kind: "memory", Title: "Tone", Body: "Short"})
	if err != nil {
		t.Fatal(err)
	}
	stale := m
	m.Body = "Brief"
	m.Paused = true
	m, err = s.SaveLibraryItem(ctx, m)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteLibraryItem(ctx, m.ID, stale.Revision); !errors.Is(err, ErrLibraryConflict) {
		t.Fatal("stale delete", err)
	}
	if _, err = s.CanvasVersions(ctx, m.ID); !errors.Is(err, ErrLibraryConflict) {
		t.Fatal("memory versions exposed")
	}
	v := LibraryItem{ProjectID: p.ID, Kind: "canvas", Title: "Outline"}
	for i := 1; i <= 15; i++ {
		v.Body = strings.Repeat("A", i)
		v, err = s.SaveLibraryItem(ctx, v)
		if err != nil || v.Revision != int64(i) {
			t.Fatal(i, err)
		}
	}
	items, err := s.Library(ctx, "", "")
	if err != nil || len(items) != 1 || !items[0].Paused || items[0].Body != "Brief" {
		t.Fatal("personal library", err)
	}
	items, err = s.Library(ctx, p.ID, "canvas")
	if err != nil || len(items) != 1 || items[0].ID != v.ID || items[0].Body != "" {
		t.Fatal("memory returned with canvases", err)
	}
	items, err = s.Library(ctx, p.ID, "")
	if err != nil || len(items) != 2 {
		t.Fatal("project library", err)
	}
	for _, item := range items {
		if item.Kind == "canvas" && item.Body != "" {
			t.Fatal("canvas in summary")
		}
	}
	stale = v
	stale.Revision--
	if _, err = s.SaveLibraryItem(ctx, stale); !errors.Is(err, ErrLibraryConflict) {
		t.Fatal("stale update", err)
	}
	versions, err := s.CanvasVersions(ctx, v.ID)
	if err != nil || len(versions) != 12 || versions[0].Revision != 15 || versions[11].Body != "AAAA" {
		t.Fatal("version retention", err)
	}
	latest, err := s.GetProject(ctx, p.ID)
	if err != nil || latest.LibraryToken == "" || latest.Revision != p.Revision {
		t.Fatal("library changed context", err)
	}
	if err = s.DeleteProject(ctx, p.ID, p.Revision, false, "", latest.LibraryToken); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CanvasVersions(ctx, v.ID); !errors.Is(err, ErrLibraryConflict) {
		t.Fatal("orphan canvas", err)
	}
	if err = s.DeleteLibraryItem(ctx, m.ID, m.Revision); err != nil {
		t.Fatal(err)
	}
}

func TestProjectRemovalRejectsStaleLibrary(t *testing.T) {
	ctx := context.Background()
	s := projectTestStore(t)
	p, err := s.SaveProject(ctx, "", ProjectInput{Name: "Changing library"})
	if err != nil {
		t.Fatal(err)
	}
	v := LibraryItem{Kind: "memory", Title: "Language", Body: "English", ProjectID: p.ID}
	for _, body := range []string{"English", "Spanish"} {
		confirmed, err := s.GetProject(ctx, p.ID)
		if err != nil {
			t.Fatal(err)
		}
		v.Body = body
		v, err = s.SaveLibraryItem(ctx, v)
		if err != nil {
			t.Fatal(err)
		}
		for _, deleteMembers := range []bool{false, true} {
			if err = s.DeleteProject(ctx, p.ID, p.Revision, deleteMembers, confirmed.MembershipToken, confirmed.LibraryToken); !errors.Is(err, ErrProjectChanged) {
				t.Fatal("stale library confirmation accepted", err)
			}
		}
		items, err := s.Library(ctx, p.ID, "")
		if err != nil || len(items) != 1 || items[0].Body != body {
			t.Fatal("concurrent save lost", err)
		}
	}
}

func TestLibraryEditorLimits(t *testing.T) {
	ctx := context.Background()
	s := projectTestStore(t)
	pair := "\U0001F30A"
	v := LibraryItem{Kind: "memory", Title: strings.Repeat(pair, 50), Body: strings.Repeat(pair, 1000)}
	if _, err := s.SaveLibraryItem(ctx, v); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []LibraryItem{
		{Kind: "memory", Title: v.Title + "a", Body: "ok"},
		{Kind: "memory", Title: "a\nb", Body: "ok"},
		{Kind: "memory", Title: "ok", Body: v.Body + "a"},
		{Kind: "canvas", Title: "ok", Body: strings.Repeat(pair, 60001)},
	} {
		if _, err := s.SaveLibraryItem(ctx, invalid); !errors.Is(err, ErrLibraryInput) {
			t.Fatal("invalid library input accepted", err)
		}
	}
}

func TestLibraryMigratesSchema34AndSurvivesHistoryClear(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "upgrade.sqlite")
	previous, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	project, err := previous.SaveProject(ctx, "", ProjectInput{Name: "Existing project", Instructions: "Before upgrade"})
	if err != nil {
		t.Fatal(err)
	}
	conversation, err := previous.CreateConversation(ctx, "Existing conversation")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = previous.db.Exec(removeLibrarySchema + "PRAGMA user_version=34;"); err != nil {
		t.Fatal(err)
	}
	if err = previous.Close(); err != nil {
		t.Fatal(err)
	}
	upgraded, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer upgraded.Close()
	if pragmaInt(t, upgraded.db, "user_version") != schemaVersion {
		t.Fatal("upgrade incomplete")
	}
	if view, err := upgraded.LoadConversation(ctx, conversation.ID); err != nil || view.Title != conversation.Title {
		t.Fatal("lost existing conversation", err)
	}
	p, err := upgraded.GetProject(ctx, project.ID)
	if err != nil || p.Instructions != project.Instructions || p.LibraryToken != "" {
		t.Fatal("unexpected project change", err)
	}
	item, err := upgraded.SaveLibraryItem(ctx, LibraryItem{Kind: "canvas", ProjectID: project.ID, Title: "Project draft", Body: "Saved independently"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = upgraded.SaveLibraryItem(ctx, LibraryItem{Kind: "memory", Title: "Tone", Body: "Brief"}); err != nil {
		t.Fatal(err)
	}
	if err = upgraded.ClearChatData(ctx); err != nil {
		t.Fatal(err)
	}
	if items, err := upgraded.Library(ctx, project.ID, ""); err != nil || len(items) != 2 {
		t.Fatal("history clear removed library", err)
	}
	if versions, err := upgraded.CanvasVersions(ctx, item.ID); err != nil || len(versions) != 1 || versions[0].Body != item.Body {
		t.Fatal("lost canvas body", err)
	}
}
