package persistence

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"regexp"

	"github.com/google/uuid"
)

var ErrBrowserAppRecovery = errors.New("App database replacement was interrupted; restart Cove to recover before using this copy")
var browserBackupName = regexp.MustCompile(`^(upgrade|before-import|before-recovery)-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.sqlite$`)

func validBrowserBackup(name string) bool { return browserBackupName.MatchString(name) }
func validBrowserInstanceID(id string) bool {
	parsed, err := uuid.Parse(id)
	return err == nil && parsed.String() == id
}

type browserReplacement struct {
	Original BrowserInstance `json:"original"`
	Before   string          `json:"before"`
}

// The old registry and rollback snapshot are durable before replacing data.
// A crash before the final registry rename always rolls back at startup. The
// final rename commits the new row and removes the intent together.
func (store *BrowserApps) beginReplacementLocked(ctx context.Context, db *AppDatabase, conn *sql.Conn, row BrowserInstance, purpose string) error {
	if _, pending := store.index.Replacements[row.ID]; pending {
		return ErrBrowserAppRecovery
	}
	before := "before-" + purpose + "-" + uuid.NewString() + ".sqlite"
	if !validBrowserBackup(before) {
		return errors.New("invalid backup purpose")
	}
	if err := copyAppDatabase(ctx, conn, filepath.Join(db.directory, before), false); err != nil {
		return err
	}
	store.index.Replacements[row.ID] = browserReplacement{Original: cloneBrowserInstance(row), Before: before}
	if err := store.saveLocked(); err != nil {
		delete(store.index.Replacements, row.ID)
		return err
	}
	return nil
}
func (store *BrowserApps) finishReplacementLocked(row BrowserInstance) error {
	pending := store.index.Replacements[row.ID]
	store.index.Instances[row.ID] = row
	delete(store.index.Replacements, row.ID)
	if err := store.saveLocked(); err != nil {
		// Leave the durable rollback intent intact and fence this copy until restart.
		// Do not roll back the database without first persisting an intent: the
		// previous registry commit may have had an ambiguous acknowledgement.
		store.index.Instances[row.ID] = pending.Original
		store.index.Replacements[row.ID] = pending
		return errors.Join(err, ErrBrowserAppRecovery)
	}
	_ = os.Remove(filepath.Join(store.root, "instances", row.ID, pending.Before))
	return nil
}
func (store *BrowserApps) recoverReplacements(ctx context.Context) error {
	for id, pending := range store.index.Replacements {
		db, err := store.databaseLocked(id)
		if err != nil {
			return err
		}
		db.mu.Lock()
		conn, err := db.connection(ctx)
		if err == nil {
			err = copyAppDatabase(ctx, conn, filepath.Join(db.directory, pending.Before), true)
			conn.Close()
		}
		db.mu.Unlock()
		if err != nil {
			return errors.Join(err, ErrBrowserAppRecovery)
		}
		store.index.Instances[id] = pending.Original
		db.generation = pending.Original.Generation
		delete(store.index.Replacements, id)
		if err := store.saveLocked(); err != nil {
			return err
		}
		_ = os.Remove(filepath.Join(db.directory, pending.Before))
	}
	return nil
}
func (store *BrowserApps) cleanupDeletedLocked(id string) error {
	if !validBrowserInstanceID(id) || !store.index.Deletions[id] {
		return ErrBrowserAppMissing
	}
	if err := os.RemoveAll(filepath.Join(store.root, "instances", id)); err != nil {
		return err
	}
	delete(store.index.Deletions, id)
	if err := store.saveLocked(); err != nil {
		store.index.Deletions[id] = true
		return err
	}
	return nil
}
