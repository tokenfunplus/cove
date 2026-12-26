package persistence

import (
	"database/sql"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

func checkBackupTest(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func TestUpgradeBackupBeforeMigration(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	backups := BackupStore{Directory: dir}
	checkBackupTest(t, backups.Prepare("old", nil))
	items, err := backups.List()
	if err != nil || len(items) != 0 {
		t.Fatal("first install created a backup", err)
	}
	path := filepath.Join(dir, "cove.sqlite")
	s, err := OpenSQLite(path)
	checkBackupTest(t, err)
	_, err = s.db.Exec(removeMemorySchema + "PRAGMA user_version=37;")
	checkBackupTest(t, err)
	for _, kind := range []string{"memory", "canvas"} {
		_, err = s.SaveLibraryItem(ctx, LibraryItem{Kind: kind, Title: "Test", Body: "Saved text"})
		checkBackupTest(t, err)
	}
	checkBackupTest(t, s.Close())
	var announcements int
	announce := func() { announcements++ }
	checkBackupTest(t, backups.Prepare("current", announce))
	items, err = backups.List()
	if err != nil || len(items) != 1 || items[0].Reason != "upgrade" || announcements != 1 {
		t.Fatal("legacy install was not backed up", err)
	}
	backupDB := filepath.Join(backups.root(), items[0].ID, "data", "cove.sqlite")
	checkVersion := func() {
		db, err := sql.Open("sqlite", backupDB+"?immutable=1")
		checkBackupTest(t, err)
		defer db.Close()
		if pragmaInt(t, db, "user_version") != 37 {
			t.Fatal("original was migrated in its backup")
		}
	}
	checkVersion()
	s, err = OpenSQLite(path)
	checkBackupTest(t, err)
	checkBackupTest(t, s.Close())
	checkBackupTest(t, backups.MarkReady("current"))
	checkBackupTest(t, backups.Prepare("current", announce))
	checkBackupTest(t, backups.Prepare("new", announce))
	if announcements != 2 {
		t.Fatal("release change without a schema change must create one backup")
	}
	_, err = backups.Restore(items[0].ID)
	checkBackupTest(t, err)
	checkVersion()
	s, err = OpenSQLite(path)
	checkBackupTest(t, err)
	defer s.Close()
	if pragmaInt(t, s.db, "user_version") != schemaVersion {
		t.Fatal("restored schema did not migrate")
	}
	for _, kind := range []string{"memory", "canvas"} {
		items, err := s.Library(ctx, "", kind)
		if err != nil || len(items) != 1 || items[0].Title != "Test" {
			t.Fatal("missing saved work", kind, err)
		}
	}
}

func TestBackupScopeRestoreAndRollBack(t *testing.T) {
	dir := t.TempDir()
	ctx := t.Context()
	backups := BackupStore{Directory: dir}
	path := filepath.Join(dir, "cove.sqlite")
	core, err := OpenSQLite(path)
	checkBackupTest(t, err)
	conversation, err := core.CreateConversation(ctx, "Saved chat")
	checkBackupTest(t, err)
	doc, err := documents.Parse(ctx, documents.Input{Name: "note.txt", Data: []byte("File contents")})
	checkBackupTest(t, err)
	docs := []documents.Prepared{doc}
	batch, err := core.BeginGenerationBatch(ctx, BeginGenerationBatchInput{
		ConversationID: conversation.ID, ClientRequestID: "fixture", Body: "Read this",
		InputContent: documents.Prompt("Read this", docs), Attachments: docs,
		Targets: []GenerationTargetInput{{ProviderID: "local", ModelID: "model", Snapshot: ProviderSnapshot{ProviderID: "local", ModelID: "model"}}},
	})
	checkBackupTest(t, err)
	checkBackupTest(t, core.Close())
	installed := filepath.Join(dir, "browser-apps")
	apps, err := OpenBrowserApps(installed)
	checkBackupTest(t, err)
	app := recoveryCopy(t, apps)
	checkBackupTest(t, apps.Close())
	photos := filepath.Join(installed, "instances", app.ID, "photos")
	checkBackupTest(t, os.MkdirAll(photos, 0700))
	photo := filepath.Join(photos, "saved")
	checkBackupTest(t, os.WriteFile(photo, []byte("original"), 0600))
	checkBackupTest(t, os.WriteFile(filepath.Join(photos, ".upload-1"), []byte("unfinished"), 0600))
	policy := filepath.Join(dir, "privacy-policy.json")
	checkBackupTest(t, os.WriteFile(policy, []byte(`{"project":true}`), 0600))
	excluded := []string{"insecure-test-provider-secrets.json", "chrome-grant.json", "model.gguf", "logs", "browser-apps/transfer.seed"}
	for _, name := range excluded {
		checkBackupTest(t, os.WriteFile(filepath.Join(dir, name), []byte("excluded"), 0600))
	}
	item, err := backups.Create()
	checkBackupTest(t, err)
	data := filepath.Join(backups.root(), item.ID, "data")
	for _, name := range append(excluded, BackupDirectory, filepath.Join("browser-apps", "instances", app.ID, "photos", ".upload-1")) {
		if _, err := os.Lstat(filepath.Join(data, name)); !errors.Is(err, fs.ErrNotExist) {
			t.Fatal("unexpected backup entry", name)
		}
	}
	checkBackupTest(t, os.WriteFile(photo, []byte("changed"), 0600))
	checkBackupTest(t, os.Remove(policy))
	before, err := backups.Restore(item.ID)
	checkBackupTest(t, err)
	if before.Reason != "restore" || before.ID == item.ID {
		t.Fatal("rollback point missing")
	}
	if _, err := os.Lstat(filepath.Join(backups.root(), before.ID, "data", "browser-apps", "transfer.seed")); !errors.Is(err, fs.ErrNotExist) {
		t.Fatal("rollback point contains the host identity")
	}
	if _, err := os.Lstat(filepath.Join(backups.root(), before.ID, "data", "browser-apps", "instances", app.ID, "photos", ".upload-1")); !errors.Is(err, fs.ErrNotExist) {
		t.Fatal("rollback point contains an unfinished photo upload")
	}
	contents, err := os.ReadFile(photo)
	if err != nil || string(contents) != "original" {
		t.Fatal("missing photo", err)
	}
	contents, err = os.ReadFile(policy)
	if err != nil || string(contents) != `{"project":true}` {
		t.Fatal("missing policy", err)
	}
	core, err = OpenSQLite(path)
	checkBackupTest(t, err)
	attachments, err := core.LoadBatchAttachments(ctx, batch.ID)
	if err != nil || len(attachments) != 1 || attachments[0].Snapshot.Name != "note.txt" {
		t.Fatal("missing attachment", err)
	}
	checkBackupTest(t, core.Close())
	_, err = backups.Restore(before.ID)
	checkBackupTest(t, err)
	if _, err = os.Stat(policy); !errors.Is(err, fs.ErrNotExist) {
		t.Fatal("policy from a later backup leaked back")
	}
	contents, err = os.ReadFile(photo)
	if err != nil || string(contents) != "changed" {
		t.Fatal("lost newer photo", err)
	}
	for _, name := range excluded {
		contents, err = os.ReadFile(filepath.Join(dir, name))
		if err != nil || string(contents) != "excluded" {
			t.Fatal("modified unrelated data", name)
		}
	}
}

func TestBackupRejectsTamperAndLinks(t *testing.T) {
	dir := t.TempDir()
	backups := BackupStore{Directory: dir}
	path := filepath.Join(dir, "cove.sqlite")
	s, err := OpenSQLite(path)
	checkBackupTest(t, err)
	checkBackupTest(t, s.Close())
	item, err := backups.Create()
	checkBackupTest(t, err)
	before, err := snapshotFiles(dir, "")
	checkBackupTest(t, err)
	db := filepath.Join(backups.root(), item.ID, "data", "cove.sqlite")
	checkBackupTest(t, os.WriteFile(db, []byte("damaged"), 0600))
	for _, id := range []string{item.ID, "../../other", "../" + item.ID} {
		if _, err := backups.Restore(id); err == nil {
			t.Fatal("restored invalid item")
		}
	}
	checkBackupTest(t, os.Remove(db))
	checkBackupTest(t, os.Symlink(path, db))
	if _, err := backups.Restore(item.ID); err == nil {
		t.Fatal("restored symlink")
	}
	after, err := snapshotFiles(dir, "")
	if err != nil || before != after {
		t.Fatal("failed verification changed live files")
	}
	checkBackupTest(t, os.Symlink(path, filepath.Join(dir, "privacy-policy.json")))
	if _, err := backups.Create(); err == nil {
		t.Fatal("backed up symlink")
	}
	checkBackupTest(t, os.Remove(filepath.Join(dir, "privacy-policy.json")))
	checkBackupTest(t, os.Symlink(t.TempDir(), filepath.Join(dir, "browser-apps")))
	if _, err := backups.Create(); err == nil {
		t.Fatal("followed linked parent of Mini App stores")
	}
}

func TestRestoreRecoversCommittedWALAndRejectsUnreadablePolicy(t *testing.T) {
	// Simulate an unclean exit by retaining the files before SQLite's
	// final checkpoint. No backup operation touches the writer's directory.
	writerDir := t.TempDir()
	writer, err := OpenSQLite(filepath.Join(writerDir, "cove.sqlite"))
	checkBackupTest(t, err)
	defer writer.Close()
	_, err = writer.db.Exec("PRAGMA wal_checkpoint(TRUNCATE)")
	checkBackupTest(t, err)
	chat, err := writer.CreateConversation(t.Context(), "Saved in WAL")
	checkBackupTest(t, err)
	dir := filepath.Join(t.TempDir(), "offline")
	_, err = snapshotFiles(writerDir, dir)
	checkBackupTest(t, err)
	if info, err := os.Stat(filepath.Join(dir, "cove.sqlite-wal")); err != nil || info.Size() == 0 {
		t.Fatal("missing WAL fixture")
	}
	backups := BackupStore{Directory: dir}
	good, err := backups.Create()
	checkBackupTest(t, err)
	policy := filepath.Join(dir, "privacy-policy.json")
	checkBackupTest(t, os.WriteFile(policy, []byte("invalid"), 0600))
	bad, err := backups.Create()
	checkBackupTest(t, err)
	checkBackupTest(t, os.WriteFile(policy, []byte("{}"), 0600))
	before, err := snapshotFiles(dir, "")
	checkBackupTest(t, err)
	if _, err = backups.Restore(bad.ID); err == nil {
		t.Fatal("restored an unreadable policy with a valid digest")
	}
	after, err := snapshotFiles(dir, "")
	if err != nil || after != before {
		t.Fatal("failed validation changed saved work")
	}
	_, err = backups.Restore(good.ID)
	checkBackupTest(t, err)
	restored, err := OpenSQLite(filepath.Join(dir, "cove.sqlite"))
	checkBackupTest(t, err)
	defer restored.Close()
	_, err = restored.LoadConversation(t.Context(), chat.ID)
	checkBackupTest(t, err)
}

func TestInterruptedRestoreResumesRollback(t *testing.T) {
	for _, phase := range []string{"moving", "installing", "rolling back"} {
		t.Run(phase, func(t *testing.T) {
			dir := t.TempDir()
			backup := BackupStore{Directory: dir}
			checkBackupTest(t, backup.open())
			pending := filepath.Join(backup.root(), ".restoring")
			old, next := filepath.Join(pending, "data"), filepath.Join(pending, "next")
			checkBackupTest(t, os.MkdirAll(old, 0700))
			checkBackupTest(t, os.MkdirAll(next, 0700))
			checkBackupTest(t, writeBackupMetadata(filepath.Join(pending, ".transaction"), []byte("Cove restore 1")))
			checkBackupTest(t, os.WriteFile(filepath.Join(old, "cove.sqlite"), []byte("old"), 0600))
			if phase == "moving" {
				checkBackupTest(t, os.WriteFile(filepath.Join(dir, "privacy-policy.json"), []byte("{}"), 0600))
			} else {
				checkBackupTest(t, os.WriteFile(filepath.Join(old, "privacy-policy.json"), []byte("{}"), 0600))
				sum, err := snapshotFiles(old, "")
				checkBackupTest(t, err)
				checkBackupTest(t, os.WriteFile(filepath.Join(pending, ".installing"), []byte(sum.digest), 0600))
				dest := dir
				if phase == "rolling back" {
					dest = next
				}
				checkBackupTest(t, os.WriteFile(filepath.Join(dest, "cove.sqlite"), []byte("new"), 0600))
			}
			checkBackupTest(t, backup.RecoverRestore())
			checkBackupTest(t, backup.RecoverRestore())
			body, err := os.ReadFile(filepath.Join(dir, "cove.sqlite"))
			if err != nil || string(body) != "old" {
				t.Fatal("lost prior database")
			}
			_, err = os.Stat(filepath.Join(dir, "privacy-policy.json"))
			checkBackupTest(t, err)
		})
	}
}
