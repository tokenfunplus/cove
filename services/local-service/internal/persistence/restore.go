package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"

	"github.com/google/uuid"
)

// A restored data folder can contain a database from another release even
// when the last-launch stamp is current. Respect committed WAL pages.
func currentBackupSchema(path string) bool {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() {
		return false
	}
	uri := url.URL{Scheme: "file", Path: filepath.ToSlash(path), RawQuery: "mode=ro"}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return false
	}
	defer db.Close()
	version, err := readPragmaInt(db, "user_version")
	return err == nil && version == schemaVersion
}

func verifySQLite(path string) error {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		return errors.New("missing or empty backup database")
	}
	uri := url.URL{Scheme: "file", Path: filepath.ToSlash(path), RawQuery: "mode=rw"}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return err
	}
	defer db.Close()
	var status string
	if err := db.QueryRow("PRAGMA integrity_check").Scan(&status); err != nil || status != "ok" {
		return errors.New("backup database did not pass its integrity check")
	}
	return nil
}

// Exercise database recovery and migration only in the private working copy.
// Opening a SQLite file in place could checkpoint a WAL in the saved backup.
func checkStagedData(dir string) error {
	core := filepath.Join(dir, "cove.sqlite")
	if err := verifySQLite(core); err != nil {
		return err
	}
	store, err := OpenSQLite(core)
	if err != nil {
		return err
	}
	defer store.Close()
	if err = store.replayGenerationSettlements(context.Background()); err != nil {
		return err
	}
	var count int
	if err = store.db.QueryRow("SELECT count(*) FROM conversations").Scan(&count); err != nil {
		return err
	}
	var status string
	if err = store.db.QueryRow("PRAGMA integrity_check").Scan(&status); err != nil || status != "ok" {
		return errors.New("restored database failed verification after migration")
	}
	if policy, err := os.ReadFile(filepath.Join(dir, "privacy-policy.json")); !errors.Is(err, fs.ErrNotExist) {
		var p map[string]bool
		if err != nil || json.Unmarshal(policy, &p) != nil || p == nil {
			return errors.New("invalid saved privacy policy")
		}
	}
	appsDir := filepath.Join(dir, "browser-apps")
	apps, err := OpenBrowserApps(appsDir)
	if err != nil {
		return err
	}
	installed := apps.List()
	if err = apps.Close(); err != nil {
		return err
	}
	for _, app := range installed {
		if info, err := os.Stat(filepath.Join(appsDir, "releases", app.ReleaseID)); err != nil || !info.IsDir() {
			return errors.New("missing saved Mini App release")
		}
		// A newly installed copy can have no database until it first runs.
		db := filepath.Join(appsDir, "instances", app.ID, "data.sqlite")
		if _, err := os.Stat(db); !errors.Is(err, fs.ErrNotExist) {
			if err = verifySQLite(db); err != nil {
				return err
			}
		}
	}
	tasks := filepath.Join(dir, "browser-app-tasks.sqlite")
	if _, err := os.Stat(tasks); !errors.Is(err, fs.ErrNotExist) {
		if err = verifySQLite(tasks); err != nil {
			return err
		}
	}
	taskStore, err := OpenAppRuntimeTasks(store, tasks)
	if err != nil {
		return err
	}
	return taskStore.CloseTasks()
}

// Restore verifies a fresh copy, then publishes the displaced files as a
// separate restore point. No live data is moved until verification succeeds.
func (s BackupStore) Restore(id string) (Backup, error) {
	if err := s.RecoverRestore(); err != nil {
		return Backup{}, err
	}
	manifest, err := s.manifest(id)
	if err != nil {
		return Backup{}, err
	}
	stage, err := os.MkdirTemp(s.root(), ".stage-*")
	if err != nil {
		return Backup{}, err
	}
	defer os.RemoveAll(stage)
	next := filepath.Join(stage, "next")
	if _, err = snapshotFiles(filepath.Join(s.root(), id, "data"), next); err != nil {
		return Backup{}, err
	}
	sum, err := snapshotFiles(next, "")
	if err != nil || sum.bytes != manifest.Bytes || sum.digest != manifest.Digest {
		return Backup{}, errors.New("backup contents do not match the manifest")
	}
	if err = checkStagedData(next); err != nil {
		return Backup{}, err
	}
	if err = os.Mkdir(filepath.Join(stage, "data"), 0700); err != nil {
		return Backup{}, err
	}
	if err = writeBackupMetadata(filepath.Join(stage, ".transaction"), []byte("Cove restore 1")); err != nil {
		return Backup{}, err
	}
	pending := filepath.Join(s.root(), ".restoring")
	if err = os.Rename(stage, pending); err != nil {
		return Backup{}, err
	}
	point, err := s.install(pending)
	if err != nil {
		return point, errors.Join(err, s.RecoverRestore())
	}
	return point, nil
}

func (s BackupStore) install(pending string) (Backup, error) {
	if err := syncDirectory(s.root()); err != nil {
		return Backup{}, err
	}
	old := filepath.Join(pending, "data")
	if err := moveStores(s.Directory, old); err != nil {
		return Backup{}, err
	}
	// Moving whole instance directories also moves unfinished uploads. Drop
	// those temporary files from the displaced copy before publishing it.
	displaced, err := os.OpenRoot(old)
	if err != nil {
		return Backup{}, err
	}
	sum, err := walkBackupFiles(old, "", func(rel string) error {
		if err := displaced.Remove(rel); err != nil {
			return err
		}
		return syncDirectory(filepath.Join(old, filepath.Dir(rel)))
	})
	err = errors.Join(err, displaced.Close())
	if err != nil {
		return Backup{}, err
	}
	if err = writeBackupMetadata(filepath.Join(pending, ".installing"), []byte(sum.digest)); err != nil {
		return Backup{}, err
	}
	if err = moveStores(filepath.Join(pending, "next"), s.Directory); err != nil {
		return Backup{}, err
	}
	// The directory rename in publish commits the replacement and makes
	// the previous state available as a normal backup in the same operation.
	return s.publish(pending, "restore", sum)
}

// RecoverRestore is idempotent after interruption in either direction.
// Before .installing, only old files have moved. After .installing, move
// the partial replacement out of the way before putting any old files back.
func (s BackupStore) RecoverRestore() error {
	if err := s.open(); err != nil {
		return err
	}
	pending := filepath.Join(s.root(), ".restoring")
	for _, dir := range []string{pending, filepath.Join(pending, "next"), filepath.Join(pending, "data")} {
		fi, err := os.Lstat(dir)
		if dir == pending && errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil || !fi.IsDir() {
			return errors.New("invalid pending restore")
		}
	}
	if b, err := readBackupMetadata(filepath.Join(pending, ".transaction")); err != nil || string(b) != "Cove restore 1" {
		return errors.New("unknown pending restore")
	}
	installing := filepath.Join(pending, ".installing")
	if saved, err := readBackupMetadata(installing); err == nil {
		old, err := snapshotFiles(filepath.Join(pending, "data"), "")
		if err != nil || old.digest != string(saved) {
			return errors.New("previous data failed verification during recovery")
		}
		if err = moveStores(s.Directory, filepath.Join(pending, "next")); err != nil {
			return err
		}
		if err = os.Remove(installing); err != nil {
			return err
		}
		if err = syncDirectory(pending); err != nil {
			return err
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if err := moveStores(filepath.Join(pending, "data"), s.Directory); err != nil {
		return err
	}
	// Never allow a crash during cleanup to look like an incomplete swap.
	done := filepath.Join(s.root(), ".discard-"+uuid.NewString())
	if err := os.Rename(pending, done); err != nil {
		return err
	}
	if err := syncDirectory(s.root()); err != nil {
		return err
	}
	return os.RemoveAll(done)
}

func moveStores(from, to string) error {
	hasApps, err := appStoreParent(from, false)
	if err != nil {
		return err
	}
	if _, err := appStoreParent(to, hasApps); err != nil {
		return err
	}
	for _, name := range backupStoreNames() {
		source, target := filepath.Join(from, name), filepath.Join(to, name)
		if _, err := os.Lstat(source); errors.Is(err, fs.ErrNotExist) {
			continue
		} else if err != nil {
			return err
		}
		if _, err := os.Lstat(target); !errors.Is(err, fs.ErrNotExist) {
			return errors.New("conflicting data during restore")
		}
		if err := os.Rename(source, target); err != nil {
			return err
		}
	}
	if hasApps {
		err = errors.Join(syncDirectory(filepath.Join(to, "browser-apps")), syncDirectory(filepath.Join(from, "browser-apps")))
	}
	return errors.Join(err, syncDirectory(to), syncDirectory(from))
}
