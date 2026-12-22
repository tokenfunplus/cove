package persistence

import (
	"context"
	"fmt"
	"path/filepath"
	"testing"
	"time"
)

func TestHistoryFiltersApplyBeforeSearchLimitAndRetainDebateMetadata(t *testing.T) {
	ctx := context.Background()
	store, err := OpenSQLite(filepath.Join(t.TempDir(), "history.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	browser, err := store.CreateBrowserConversation(ctx, "Needle browser")
	if err != nil {
		t.Fatal(err)
	}
	old, err := store.CreateDebate(ctx, DebateSession{ClientRequestID: "older-debate", Topic: "Needle older debate", Status: "paused", Round: 4})
	if err != nil {
		t.Fatal(err)
	}
	cutoff := time.Now().UTC().Add(-24 * time.Hour)
	if _, err = store.db.Exec(`UPDATE conversations SET updated_at=? WHERE id=?`, cutoff.Add(-time.Nanosecond).UnixNano(), old.ID); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 60; i++ {
		if _, err = store.CreateConversation(ctx, fmt.Sprintf("Needle newer chat %02d", i)); err != nil {
			t.Fatal(err)
		}
	}
	matched, err := store.SearchFilteredConversations(ctx, "Needle", false, ConversationSearchFilter{Kind: "debate"})
	if err != nil || len(matched) != 1 || matched[0].ID != old.ID || matched[0].DebateID != old.ID || matched[0].DebateStatus != "paused" || matched[0].DebateRound != 4 {
		t.Fatal("type filtering lost an older result or its status", err)
	}
	matched, err = store.SearchFilteredConversations(ctx, "Needle", false, ConversationSearchFilter{Kind: "debate", UpdatedAfter: &cutoff})
	if err != nil || len(matched) != 0 {
		t.Fatal("activity filter included an older debate", err)
	}
	if _, err = store.db.Exec(`UPDATE conversations SET updated_at=? WHERE id=?`, cutoff.UnixNano(), old.ID); err != nil {
		t.Fatal(err)
	}
	matched, err = store.SearchFilteredConversations(ctx, "Needle", false, ConversationSearchFilter{Kind: "debate", UpdatedAfter: &cutoff})
	if err != nil || len(matched) != 1 {
		t.Fatal("activity cutoff must be inclusive", err)
	}
	matched, err = store.SearchFilteredConversations(ctx, "Needle", false, ConversationSearchFilter{Kind: "chat", UpdatedAfter: &cutoff})
	if err != nil || len(matched) != 50 {
		t.Fatal("chat search lost its bounded result cap", err)
	}
	for _, item := range matched {
		if item.Kind != "chat" || item.DebateID != "" {
			t.Fatal("chat filter included a non-chat result")
		}
	}
	matched, err = store.SearchFilteredConversations(ctx, "Needle", false, ConversationSearchFilter{Kind: "browser"})
	if err != nil || len(matched) != 1 || matched[0].ID != browser.ID || matched[0].Kind != "browser" {
		t.Fatal("browser search lost an older matching result", err)
	}
	if err = store.SetConversationArchived(ctx, old.ID, true); err != nil {
		t.Fatal(err)
	}
	matched, err = store.SearchFilteredConversations(ctx, "Needle", true, ConversationSearchFilter{Kind: "debate", UpdatedAfter: &cutoff})
	if err != nil || len(matched) != 1 || !matched[0].Archived {
		t.Fatal("archive filters did not compose", err)
	}
	old.Status, old.Round = "running", 8
	if err = store.SaveDebate(ctx, old); err != nil {
		t.Fatal(err)
	}
	listed, err := store.ListArchivedConversations(ctx)
	if err != nil || len(listed) != 1 || listed[0].DebateStatus != "running" || listed[0].DebateRound != 8 {
		t.Fatal("list metadata did not reflect current Debate state", err)
	}
}

func TestBrowserHistoryMigrationPreservesRenamesAndSkipsLookalikes(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "old.sqlite")
	store, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	ordinary, err := store.CreateConversation(ctx, "Ask Cove in Chrome")
	if err != nil {
		t.Fatal(err)
	}
	debate, err := store.CreateDebate(ctx, DebateSession{ClientRequestID: "old-debate", Topic: "Debate"})
	if err != nil {
		t.Fatal(err)
	}
	browser, err := store.CreateConversation(ctx, "Renamed reading notes")
	if err != nil {
		t.Fatal(err)
	}
	batch, err := store.BeginGenerationBatch(ctx, BeginGenerationBatchInput{
		ConversationID: browser.ID, ClientRequestID: browser.ID + "/f97bdc10-ed5d-4276-9377-06a5893c921f",
		Body: "Browser history needle", LocalOnly: true,
		Targets: []GenerationTargetInput{{ProviderID: "cove-local", ModelID: "local", Snapshot: ProviderSnapshot{ProviderID: "cove-local", ModelID: "local"}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := store.SetConversationArchived(ctx, browser.ID, true); err != nil {
		t.Fatal(err)
	}
	if _, err := store.db.Exec(removeLibrarySchema + `ALTER TABLE conversations DROP COLUMN kind; PRAGMA user_version=33;`); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	for id, kind := range map[string]string{ordinary.ID: "chat", debate.ID: "debate", browser.ID: "browser"} {
		if view, err := store.LoadConversation(ctx, id); err != nil || view.Kind != kind {
			t.Fatalf("history migration lost %s identity: %v", kind, err)
		}
	}
	list, err := store.ListArchivedConversations(ctx)
	if err != nil || len(list) != 1 || list[0].Kind != "browser" || list[0].Title != browser.Title {
		t.Fatal("browser archive or title changed during migration", err)
	}
	if err := store.RenameConversation(ctx, browser.ID, "New title"); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"browser", "chat", "debate"} {
		project := ""
		hits, err := store.SearchFilteredConversations(ctx, "needle", true, ConversationSearchFilter{Kind: kind, ProjectID: &project})
		if err != nil || (kind != "browser" && len(hits) != 0) {
			t.Fatal("archived browser body matched the wrong scope", err)
		}
		if kind == "browser" && (len(hits) != 1 || hits[0].Title != "New title" || hits[0].MessageID != batch.UserMessageID) {
			t.Fatal("renamed browser chat lost its body match")
		}
	}
}

func TestHistoryTypeFilterAlsoAppliesToMessageBodySearch(t *testing.T) {
	ctx := context.Background()
	store, err := OpenSQLite(filepath.Join(t.TempDir(), "body.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	conversation, err := store.CreateConversation(ctx, "A title without the search phrase")
	if err != nil {
		t.Fatal(err)
	}
	message, err := store.AddMessage(ctx, conversation.ID, MessageInput{Role: "user", Body: "A matching phrase in the body"})
	if err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"chat", "debate"} {
		matched, err := store.SearchFilteredConversations(ctx, "matching phrase", false, ConversationSearchFilter{Kind: kind})
		if err != nil {
			t.Fatal(err)
		}
		if kind == "debate" && len(matched) != 0 {
			t.Fatal("message search escaped its type scope")
		}
		if kind == "chat" && (len(matched) != 1 || matched[0].MessageID != message.ID) {
			t.Fatal("filtered phrase search lost its original message reference")
		}
	}
}
