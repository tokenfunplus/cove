package persistence

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
)

// Backups live beside the databases, including when Cove uses a protected
// volume. Session grants, secrets, model downloads and logs are outside this
// allowlist. The caller must hold the data directory lock through maintenance.
const BackupDirectory = "Cove Backups"

func sharedStoreNames() []string {
	return []string{
		"cove.sqlite", "cove.sqlite-wal", "cove.sqlite-shm", "cove.sqlite-journal",
		"cove.sqlite.pending",
		"privacy-policy.json", "browser-app-tasks.sqlite",
		"browser-app-tasks.sqlite-wal", "browser-app-tasks.sqlite-shm",
		"browser-app-tasks.sqlite-journal", "browser-app-tasks.sqlite.pending",
	}
}

// Vault migration moves the host identity into protected storage. Backups
// and restores leave it in place by moving only the user-owned App stores.
func ProtectedStoreNames() []string {
	return append(sharedStoreNames(), "browser-apps", BackupDirectory)
}

func backupStoreNames() []string {
	return append(sharedStoreNames(), "browser-apps/registry.json", "browser-apps/releases", "browser-apps/instances")
}

// The only nested allowlist entries share this parent. Validate it before
// walking either side to avoid following a link outside the data folder.
func appStoreParent(root string, create bool) (bool, error) {
	path := filepath.Join(root, "browser-apps")
	info, err := os.Lstat(path)
	if errors.Is(err, fs.ErrNotExist) {
		if !create {
			return false, nil
		}
		return true, os.Mkdir(path, 0700)
	}
	if err != nil || !info.IsDir() {
		return false, errors.New("invalid Mini App directory")
	}
	return true, nil
}

type BackupStore struct{ Directory string }

// Only identity, time, size and purpose leave the Local Service. Entries use
// local, generated identities. A restore never takes a user-supplied path.
type Backup struct {
	ID      string    `json:"id"`
	Created time.Time `json:"created"`
	Reason  string    `json:"reason"`
	Bytes   int64     `json:"bytes"`
}

type backupManifest struct {
	Backup
	Format int    `json:"format"`
	Digest string `json:"sha256"`
}

func (s BackupStore) root() string { return filepath.Join(s.Directory, BackupDirectory) }

func (s BackupStore) open() error {
	if err := os.Mkdir(s.root(), 0700); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	if fi, err := os.Lstat(s.root()); err != nil || !fi.IsDir() || fi.Mode().Perm()&0077 != 0 {
		return errors.New("Cove Backups must be a private directory")
	}
	return nil
}

func syncDirectory(dir string) error {
	f, err := os.Open(dir)
	if err != nil {
		return err
	}
	return errors.Join(f.Sync(), f.Close())
}

func writeBackupMetadata(path string, data []byte) error {
	return writePrivateFile(path, ".metadata-*", data)
}

func writePrivateFile(path, pattern string, data []byte) error {
	dir := filepath.Dir(path)
	file, err := os.CreateTemp(dir, pattern)
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.Write(data)
	if err = errors.Join(err, file.Sync(), file.Close()); err != nil {
		return err
	}
	if err = os.Rename(file.Name(), path); err != nil {
		return err
	}
	return syncDirectory(dir)
}

func readBackupMetadata(path string) ([]byte, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > 4096 {
		return nil, errors.New("invalid backup metadata")
	}
	return os.ReadFile(path)
}

func releaseStamp(version string) string {
	return fmt.Sprintf("%s/%d", version, schemaVersion)
}

// Prepare runs before OpenSQLite, so the old schema and uncheckpointed WAL
// are still together. The marker is committed only after service startup.
func (s BackupStore) Prepare(version string, announce func()) error {
	if err := s.RecoverRestore(); err != nil {
		return err
	}
	old, err := readBackupMetadata(filepath.Join(s.root(), ".version"))
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	path := filepath.Join(s.Directory, "cove.sqlite")
	if _, err := os.Lstat(path); errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if string(old) == releaseStamp(version) && currentBackupSchema(path) {
		return nil
	}
	if announce != nil {
		announce()
	}
	_, err = s.create("upgrade")
	return err
}

func (s BackupStore) MarkReady(version string) error {
	path := filepath.Join(s.root(), ".version")
	stamp := releaseStamp(version)
	if old, err := readBackupMetadata(path); err == nil && string(old) == stamp {
		return nil
	}
	return writeBackupMetadata(path, []byte(stamp))
}

func (s BackupStore) Create() (Backup, error) {
	if err := s.RecoverRestore(); err != nil {
		return Backup{}, err
	}
	return s.create("manual")
}

func (s BackupStore) create(reason string) (Backup, error) {
	if info, err := os.Lstat(filepath.Join(s.Directory, "cove.sqlite")); err != nil || !info.Mode().IsRegular() {
		return Backup{}, errors.New("no readable Cove database to back up")
	}
	stage, err := os.MkdirTemp(s.root(), ".copy-*")
	if err != nil {
		return Backup{}, err
	}
	defer os.RemoveAll(stage)
	data := filepath.Join(stage, "data")
	source, err := snapshotFiles(s.Directory, data)
	if err != nil {
		return Backup{}, err
	}
	copy, err := snapshotFiles(data, "")
	if err != nil || copy != source {
		return Backup{}, errors.New("backup verification failed")
	}
	return s.publish(stage, reason, copy)
}

func (s BackupStore) publish(stage, reason string, sum backupSum) (Backup, error) {
	item := Backup{ID: uuid.NewString(), Created: time.Now().UTC(), Reason: reason, Bytes: sum.bytes}
	payload, err := json.Marshal(backupManifest{Backup: item, Format: 1, Digest: sum.digest})
	if err != nil {
		return Backup{}, err
	}
	if err = writeBackupMetadata(filepath.Join(stage, "manifest.json"), payload); err != nil {
		return Backup{}, err
	}
	if err = os.Rename(stage, filepath.Join(s.root(), item.ID)); err != nil {
		return Backup{}, err
	}
	return item, syncDirectory(s.root())
}

func (s BackupStore) manifest(id string) (backupManifest, error) {
	var m backupManifest
	uid, err := uuid.Parse(id)
	if err != nil || uid.String() != id {
		return m, errors.New("invalid backup identifier")
	}
	path := filepath.Join(s.root(), id)
	if info, err := os.Lstat(path); err != nil || !info.IsDir() {
		return m, errors.New("backup unavailable")
	}
	raw, err := readBackupMetadata(filepath.Join(path, "manifest.json"))
	if err != nil || json.Unmarshal(raw, &m) != nil || m.Format != 1 || m.ID != id || m.Created.IsZero() ||
		m.Bytes < 0 || !slices.Contains([]string{"manual", "upgrade", "restore"}, m.Reason) {
		return backupManifest{}, errors.New("invalid backup manifest")
	}
	return m, nil
}

func (s BackupStore) List() ([]Backup, error) {
	if err := s.RecoverRestore(); err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(s.root())
	if err != nil {
		return nil, err
	}
	items := []Backup{}
	for _, d := range entries {
		if d.IsDir() {
			if m, err := s.manifest(d.Name()); err == nil {
				items = append(items, m.Backup)
			}
		}
	}
	slices.SortFunc(items, func(a, b Backup) int { return b.Created.Compare(a.Created) })
	return items, nil
}

type backupSum struct {
	digest string
	bytes  int64
}

// The digest covers the ordered directory structure, paths, file sizes and
// contents. Paths come from the filesystem, never from a backup manifest.
func snapshotFiles(src, dst string) (backupSum, error) {
	return walkBackupFiles(src, dst, nil)
}

func walkBackupFiles(src, dst string, onPartialUpload func(string) error) (backupSum, error) {
	var result backupSum
	if fi, err := os.Lstat(src); err != nil || !fi.IsDir() {
		return result, errors.New("invalid backup source")
	}
	if _, err := appStoreParent(src, false); err != nil {
		return result, err
	}
	var dirs []string
	if dst != "" {
		if err := os.Mkdir(dst, 0700); err != nil {
			return result, err
		}
		if _, err := appStoreParent(dst, true); err != nil {
			return result, err
		}
		dirs = append(dirs, filepath.Join(dst, "browser-apps"))
	}
	h := sha256.New()
	for _, name := range backupStoreNames() {
		path := filepath.Join(src, name)
		if _, err := os.Lstat(path); errors.Is(err, fs.ErrNotExist) {
			continue
		}
		err := filepath.WalkDir(path, func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			rel, err := filepath.Rel(src, path)
			if err != nil || !filepath.IsLocal(rel) {
				return errors.New("invalid backup path")
			}
			if d.IsDir() {
				fmt.Fprintf(h, "D%q\n", rel)
				if dst != "" {
					dir := filepath.Join(dst, rel)
					dirs = append(dirs, dir)
					return os.Mkdir(dir, 0700)
				}
				return nil
			}
			if !d.Type().IsRegular() {
				return errors.New("unsupported file in Cove backup")
			}
			if d.Name() == ".DS_Store" {
				return nil
			}
			if strings.HasPrefix(rel, "browser-apps/instances/") &&
				strings.HasPrefix(d.Name(), ".upload-") && filepath.Base(filepath.Dir(path)) == "photos" {
				if onPartialUpload != nil {
					return onPartialUpload(rel)
				}
				return nil
			}
			fi, err := d.Info()
			if err != nil {
				return err
			}
			in, err := os.Open(path)
			if err != nil {
				return err
			}
			defer in.Close()
			if actual, err := in.Stat(); err != nil || !os.SameFile(fi, actual) || !actual.Mode().IsRegular() {
				return errors.New("backup file changed")
			}
			fmt.Fprintf(h, "F%q %d\n", rel, fi.Size())
			var writer io.Writer = h
			var out *os.File
			if dst != "" {
				out, err = os.OpenFile(filepath.Join(dst, rel), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
				if err != nil {
					return err
				}
				writer = io.MultiWriter(h, out)
			}
			n, err := io.Copy(writer, in)
			if out != nil {
				err = errors.Join(err, out.Sync(), out.Close())
			}
			if err != nil || n != fi.Size() {
				return errors.New("could not read or write the complete backup")
			}
			result.bytes += n
			return nil
		})
		if err != nil {
			return result, err
		}
	}
	for i := len(dirs) - 1; i >= 0; i-- {
		if err := syncDirectory(dirs[i]); err != nil {
			return result, err
		}
	}
	if dst != "" {
		if err := syncDirectory(dst); err != nil {
			return result, err
		}
	}
	result.digest = hex.EncodeToString(h.Sum(nil))
	return result, nil
}
