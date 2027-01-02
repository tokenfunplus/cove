package persistence

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"sync"

	"github.com/google/uuid"
)

var browserReleaseID = regexp.MustCompile(`^[a-f0-9]{48}$`)
var ErrBrowserAppMissing = errors.New("app copy not found")
var ErrBrowserAppDisabled = errors.New("enable this app copy before opening it")
var ErrBrowserAppStartup = errors.New("the app must finish its startup migration before this operation")
var ErrPixelModelApprovalChanged = errors.New("The pixel model approval changed. Open a new review.")

type BrowserRelease struct {
	HasWasm      bool            `json:"hasWasm,omitempty"`
	PublisherKey string          `json:"publisherKey,omitempty"`
	ID           string          `json:"id"`
	Publisher    string          `json:"publisher"`
	App          string          `json:"app"`
	Version      string          `json:"version"`
	Digest       string          `json:"digest"`
	Manifest     json.RawMessage `json:"manifest"`
}
type BrowserModelRole struct {
	ID            string `json:"id"`
	ProviderID    string `json:"providerId,omitempty"`
	ModelID       string `json:"modelId,omitempty"`
	SpeechModelID string `json:"speechModelId,omitempty"`
	VoiceID       string `json:"voiceId,omitempty"`
}

type BrowserInstance struct {
	LibraryNote        string             `json:"libraryNote,omitempty"`
	ModelRoles         []BrowserModelRole `json:"modelRoles,omitempty"`
	ID                 string             `json:"id"`
	Name               string             `json:"name"`
	ReleaseID          string             `json:"releaseId"`
	PendingUpgrade     bool               `json:"pendingUpgrade,omitempty"`
	PreviousBackup     string             `json:"previousBackup,omitempty"`
	PreviousReleaseID  string             `json:"previousReleaseId,omitempty"`
	Generation         uint64             `json:"generation"`
	Revision           uint64             `json:"revision"`
	Enabled            bool               `json:"enabled"`
	Grants             []string           `json:"grants"`
	CloudEnabled       bool               `json:"cloudEnabled"`
	SpeechAutoplay     bool               `json:"speechAutoplay,omitempty"`
	PixelModelID       string             `json:"pixelModelId,omitempty"`
	PixelModelRevision uint64             `json:"pixelModelRevision,omitempty"`
	ProviderID         string             `json:"providerId,omitempty"`
	ModelID            string             `json:"modelId,omitempty"`
}

func (row BrowserInstance) ModelRole(id string) (BrowserModelRole, error) {
	for _, role := range row.ModelRoles {
		if role.ID == id {
			return role, nil
		}
	}
	return BrowserModelRole{}, errors.New("unknown model role; review the roles in App settings")
}

type browserIndex struct {
	Version      int                           `json:"version"`
	Releases     map[string]BrowserRelease     `json:"releases"`
	Instances    map[string]BrowserInstance    `json:"instances"`
	Replacements map[string]browserReplacement `json:"replacements,omitempty"`
	Deletions    map[string]bool               `json:"deletions,omitempty"`
}

// BrowserApps owns local package files, copy metadata and independent databases.
// Changes is also used by Chat's short admission checks; network discovery must
// not run while it is held. SQL requests coordinate through the database mutex.
type BrowserApps struct {
	Changes   sync.Mutex
	mu        sync.Mutex
	root      string
	index     browserIndex
	databases map[string]*AppDatabase
	ready     map[string]uint64
}

func OpenBrowserApps(root string) (*BrowserApps, error) {
	if err := os.MkdirAll(root, 0700); err != nil {
		return nil, err
	}
	store := &BrowserApps{root: root, index: browserIndex{Version: 1, Releases: map[string]BrowserRelease{}, Instances: map[string]BrowserInstance{}}, databases: map[string]*AppDatabase{}, ready: map[string]uint64{}}
	raw, err := os.ReadFile(filepath.Join(root, "registry.json"))
	if err == nil {
		if err = json.Unmarshal(raw, &store.index); err != nil {
			return nil, err
		}
		if store.index.Version != 1 || store.index.Releases == nil || store.index.Instances == nil {
			return nil, errors.New("unsupported app registry")
		}
	} else if !os.IsNotExist(err) {
		return nil, err
	}
	for id, release := range store.index.Releases {
		if !browserReleaseID.MatchString(id) || release.ID != id {
			return nil, errors.New("invalid installed release identity")
		}
	}
	for id, instance := range store.index.Instances {
		if !validBrowserInstanceID(id) || id != instance.ID || instance.Generation == 0 {
			return nil, errors.New("invalid app copy identity")
		}
		if _, ok := store.index.Releases[instance.ReleaseID]; !ok {
			return nil, errors.New("missing installed app release")
		}
	}
	if store.index.Replacements == nil {
		store.index.Replacements = map[string]browserReplacement{}
	}
	if store.index.Deletions == nil {
		store.index.Deletions = map[string]bool{}
	}
	for id, pending := range store.index.Replacements {
		if !validBrowserInstanceID(id) || pending.Original.ID != id || pending.Original.Generation == 0 || !validBrowserBackup(pending.Before) {
			return nil, errors.New("invalid pending App database replacement")
		}
		if _, exists := store.index.Instances[id]; !exists {
			return nil, errors.New("pending replacement has no App copy")
		}
		if _, exists := store.index.Releases[pending.Original.ReleaseID]; !exists {
			return nil, errors.New("pending replacement has no App release")
		}
	}
	for id := range store.index.Deletions {
		if !validBrowserInstanceID(id) {
			return nil, errors.New("invalid pending App deletion")
		}
	}
	for _, instance := range store.index.Instances {
		if instance.PreviousBackup != "" && !validBrowserBackup(instance.PreviousBackup) {
			return nil, errors.New("invalid App backup path")
		}
	}
	if err := store.recoverReplacements(context.Background()); err != nil {
		store.Close()
		return nil, err
	}
	for id := range store.index.Deletions {
		if err := store.cleanupDeletedLocked(id); err != nil {
			store.Close()
			return nil, err
		}
	}
	return store, nil
}
func (store *BrowserApps) saveLocked() error {
	raw, err := json.MarshalIndent(store.index, "", "  ")
	if err != nil {
		return err
	}
	file, err := os.CreateTemp(store.root, "registry-*.pending")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if _, err = file.Write(raw); err != nil {
		file.Close()
		return err
	}
	if err = file.Sync(); err != nil {
		file.Close()
		return err
	}
	if err = file.Close(); err != nil {
		return err
	}
	return os.Rename(file.Name(), filepath.Join(store.root, "registry.json"))
}
func cloneBrowserInstance(in BrowserInstance) BrowserInstance {
	in.ModelRoles = append([]BrowserModelRole(nil), in.ModelRoles...)
	in.Grants = append([]string{}, in.Grants...)
	return in
}
func (store *BrowserApps) List() []BrowserInstance {
	store.mu.Lock()
	defer store.mu.Unlock()
	rows := make([]BrowserInstance, 0, len(store.index.Instances))
	for _, row := range store.index.Instances {
		rows = append(rows, cloneBrowserInstance(row))
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Name == rows[j].Name {
			return rows[i].ID < rows[j].ID
		}
		return rows[i].Name < rows[j].Name
	})
	return rows
}
func (store *BrowserApps) Instance(id string) (BrowserInstance, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	row, ok := store.index.Instances[id]
	if !ok {
		return row, ErrBrowserAppMissing
	}
	if _, pending := store.index.Replacements[id]; pending {
		return row, ErrBrowserAppRecovery
	}
	return cloneBrowserInstance(row), nil
}
func (store *BrowserApps) Release(id string) (BrowserRelease, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	row, ok := store.index.Releases[id]
	if !ok {
		return row, ErrBrowserAppMissing
	}
	row.Manifest = append(json.RawMessage{}, row.Manifest...)
	return row, nil
}
func (store *BrowserApps) ReleaseDirectory(id string) (string, error) {
	if !browserReleaseID.MatchString(id) {
		return "", ErrBrowserAppMissing
	}
	store.mu.Lock()
	defer store.mu.Unlock()
	if _, ok := store.index.Releases[id]; !ok {
		return "", ErrBrowserAppMissing
	}
	return filepath.Join(store.root, "releases", id), nil
}

// SaveRelease is called only with validated package paths. The second check is
// defense against accidentally widening an installer caller in the future.
func (store *BrowserApps) SaveRelease(release BrowserRelease, files map[string][]byte) (BrowserRelease, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	for _, existing := range store.index.Releases {
		if existing.Publisher == release.Publisher && existing.App == release.App && existing.Version == release.Version {
			if existing.Digest != release.Digest {
				return release, errors.New("this version has different contents; increase the app version")
			}
			return existing, nil
		}
	}
	var random [24]byte
	if _, err := rand.Read(random[:]); err != nil {
		return release, err
	}
	release.ID = hex.EncodeToString(random[:])
	releases := filepath.Join(store.root, "releases")
	if err := os.MkdirAll(releases, 0700); err != nil {
		return release, err
	}
	staging, err := os.MkdirTemp(releases, "package-")
	if err != nil {
		return release, err
	}
	defer os.RemoveAll(staging)
	for name, raw := range files {
		if !fs.ValidPath(name) || filepath.IsAbs(name) || filepath.FromSlash(name) != name {
			return release, errors.New("unsafe resource path")
		}
		target := filepath.Join(staging, filepath.FromSlash(name))
		if err = os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return release, err
		}
		if err = os.WriteFile(target, raw, 0600); err != nil {
			return release, err
		}
	}
	installed := filepath.Join(releases, release.ID)
	if err = os.Rename(staging, installed); err != nil {
		return release, err
	}
	store.index.Releases[release.ID] = release
	if err = store.saveLocked(); err != nil {
		delete(store.index.Releases, release.ID)
		_ = os.RemoveAll(installed)
		return release, err
	}
	return release, nil
}
func (store *BrowserApps) Create(releaseID, name string, grants []string, cloud bool) (BrowserInstance, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	if _, ok := store.index.Releases[releaseID]; !ok {
		return BrowserInstance{}, ErrBrowserAppMissing
	}
	row := BrowserInstance{ID: uuid.NewString(), Name: name, ReleaseID: releaseID, Generation: 1, Revision: 1, Enabled: true, CloudEnabled: cloud, Grants: append([]string{}, grants...)}
	store.index.Instances[row.ID] = row
	if err := store.saveLocked(); err != nil {
		delete(store.index.Instances, row.ID)
		return BrowserInstance{}, err
	}
	return cloneBrowserInstance(row), nil
}
func (store *BrowserApps) Configure(row BrowserInstance, revision uint64) (BrowserInstance, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	old, ok := store.index.Instances[row.ID]
	if !ok {
		return row, ErrBrowserAppMissing
	}
	if _, pending := store.index.Replacements[row.ID]; pending {
		return row, ErrBrowserAppRecovery
	}
	if old.Revision != revision {
		return row, errors.New("app settings changed; refresh and retry")
	}
	row.ReleaseID = old.ReleaseID
	row.PreviousReleaseID = old.PreviousReleaseID
	row.PreviousBackup = old.PreviousBackup
	row.PendingUpgrade = old.PendingUpgrade
	row.Generation = old.Generation
	row.LibraryNote = old.LibraryNote
	if !row.Enabled {
		row.LibraryNote = ""
	}
	row.Revision = old.Revision + 1
	row.SpeechAutoplay = old.SpeechAutoplay && row.Enabled && slices.Contains(row.Grants, "speech.speak")
	row.PixelModelRevision = old.PixelModelRevision
	if !row.Enabled || !slices.Contains(row.Grants, "images.generate") {
		if old.PixelModelID != "" {
			row.PixelModelRevision++
		}
		row.PixelModelID = ""
	} else {
		row.PixelModelID = old.PixelModelID
	}
	row = cloneBrowserInstance(row)
	store.index.Instances[row.ID] = row
	if err := store.saveLocked(); err != nil {
		store.index.Instances[row.ID] = old
		return row, err
	}
	return cloneBrowserInstance(row), nil
}

// A host-approved library caption does not change app permissions or
// invalidate open sessions. It belongs to one installed database generation.
func (store *BrowserApps) SetLibraryNote(id string, generation, revision uint64, text string) error {
	store.mu.Lock()
	defer store.mu.Unlock()
	row, ok := store.index.Instances[id]
	if !ok {
		return ErrBrowserAppMissing
	}
	if !row.Enabled || row.Generation != generation || row.Revision != revision {
		return ErrAppGeneration
	}
	if _, pending := store.index.Replacements[id]; pending {
		return ErrBrowserAppRecovery
	}
	old := row
	row.LibraryNote = text
	store.index.Instances[id] = row
	if err := store.saveLocked(); err != nil {
		store.index.Instances[id] = old
		return err
	}
	return nil
}

func (store *BrowserApps) SetSpeechAutoplay(id string, enabled bool) error {
	store.mu.Lock()
	defer store.mu.Unlock()
	row, ok := store.index.Instances[id]
	if !ok {
		return ErrBrowserAppMissing
	}
	if row.SpeechAutoplay == enabled {
		return nil
	}
	old := row
	row.SpeechAutoplay = enabled
	store.index.Instances[id] = row
	if err := store.saveLocked(); err != nil {
		store.index.Instances[id] = old
		return err
	}
	return nil
}
func (store *BrowserApps) SetPixelModel(id, model string, approvalRevision uint64) (uint64, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	row, ok := store.index.Instances[id]
	if !ok {
		return 0, ErrBrowserAppMissing
	}
	if model != "" && row.PixelModelRevision != approvalRevision {
		return 0, ErrPixelModelApprovalChanged
	}
	// An explicit clear also advances an empty approval so a review that
	// started before the clear cannot save a model after it finishes.
	old := row
	row.PixelModelID = model
	row.PixelModelRevision++
	store.index.Instances[id] = row
	if err := store.saveLocked(); err != nil {
		store.index.Instances[id] = old
		return 0, err
	}
	return row.PixelModelRevision, nil
}
func (store *BrowserApps) databaseLocked(id string) (*AppDatabase, error) {
	row, ok := store.index.Instances[id]
	if !ok || row.ID != id {
		return nil, ErrBrowserAppMissing
	}
	if db := store.databases[id]; db != nil {
		return db, nil
	}
	// Derive the directory from the installed copy's canonical UUID. The
	// caller's lookup key never becomes part of a filesystem path.
	instance, err := uuid.Parse(row.ID)
	if err != nil || instance.String() != row.ID {
		return nil, ErrBrowserAppMissing
	}
	db, err := OpenAppDatabase(filepath.Join(store.root, "instances", instance.String()))
	if err != nil {
		return nil, err
	}
	db.generation = row.Generation
	store.databases[id] = db
	return db, nil
}
func (store *BrowserApps) Database(id string, generation uint64, requireReady bool) (*AppDatabase, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	row, ok := store.index.Instances[id]
	if !ok {
		return nil, ErrBrowserAppMissing
	}
	if !row.Enabled {
		return nil, ErrBrowserAppDisabled
	}
	if _, pending := store.index.Replacements[id]; pending {
		return nil, ErrBrowserAppRecovery
	}
	if row.Generation != generation {
		return nil, ErrAppGeneration
	}
	if requireReady && store.ready[id] != generation {
		return nil, ErrBrowserAppStartup
	}
	return store.databaseLocked(id)
}
func (store *BrowserApps) MarkReady(id string, generation uint64) error {
	store.mu.Lock()
	defer store.mu.Unlock()
	row, ok := store.index.Instances[id]
	if !ok {
		return ErrBrowserAppMissing
	}
	if _, pending := store.index.Replacements[id]; pending {
		return ErrBrowserAppRecovery
	}
	if row.Generation != generation {
		return ErrAppGeneration
	}
	if row.PendingUpgrade {
		old := row
		row.PendingUpgrade = false
		store.index.Instances[id] = row
		if err := store.saveLocked(); err != nil {
			store.index.Instances[id] = old
			return err
		}
	}
	store.ready[id] = generation
	return nil
}

// Upgrade backs up while all database operations are fenced, then switches code
// and generation atomically in the registry. App startup performs migrations.
func (store *BrowserApps) Upgrade(ctx context.Context, id, releaseID string, grants []string, cloud *bool) (BrowserInstance, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	row, ok := store.index.Instances[id]
	if !ok {
		return row, ErrBrowserAppMissing
	}
	if _, pending := store.index.Replacements[id]; pending {
		return row, ErrBrowserAppRecovery
	}
	if _, ok := store.index.Releases[releaseID]; !ok {
		return row, ErrBrowserAppMissing
	}
	if row.PreviousBackup != "" && !validBrowserBackup(row.PreviousBackup) {
		return row, errors.New("invalid App backup path")
	}
	db, err := store.databaseLocked(id)
	if err != nil {
		return row, err
	}
	db.mu.Lock()
	defer db.mu.Unlock()
	conn, err := db.connection(ctx)
	if err != nil {
		return row, err
	}
	defer conn.Close()
	preserveRecovery := row.PendingUpgrade && row.PreviousReleaseID != "" && row.PreviousBackup != ""
	backupName := row.PreviousBackup
	if !preserveRecovery {
		backupName = "upgrade-" + uuid.NewString() + ".sqlite"
		target := filepath.Join(db.directory, backupName)
		if err = copyAppDatabase(ctx, conn, target, false); err != nil {
			_ = os.Remove(target)
			return row, err
		}
	}
	old := row
	if !preserveRecovery {
		row.PreviousReleaseID = row.ReleaseID
		row.PreviousBackup = backupName
	}
	row.PendingUpgrade = true
	if cloud != nil {
		row.CloudEnabled = *cloud
	}
	row.ReleaseID = releaseID
	row.LibraryNote = ""
	row.Generation++
	row.Revision++
	row.Grants = append([]string{}, grants...)
	row.SpeechAutoplay = row.SpeechAutoplay && slices.Contains(row.Grants, "speech.speak")
	if !slices.Contains(row.Grants, "images.generate") && row.PixelModelID != "" {
		row.PixelModelRevision++
		row.PixelModelID = ""
	}
	store.index.Instances[id] = row
	if err = store.saveLocked(); err != nil {
		store.index.Instances[id] = old
		if !preserveRecovery {
			_ = os.Remove(filepath.Join(db.directory, backupName))
		}
		return old, err
	}
	db.discardUploads()
	db.generation = row.Generation
	if !preserveRecovery && old.PreviousBackup != "" {
		_ = os.Remove(filepath.Join(db.directory, old.PreviousBackup))
	}
	delete(store.ready, id)
	return cloneBrowserInstance(row), nil
}

// BrowserDatabaseVersion identifies the app and database generation reviewed by
// the user before a replacement.
type BrowserDatabaseVersion struct {
	Generation uint64 `json:"generation"`
	ReleaseID  string `json:"releaseId"`
}

func (expected BrowserDatabaseVersion) matches(row BrowserInstance) bool {
	return expected.Generation == row.Generation && expected.ReleaseID == row.ReleaseID
}

func (store *BrowserApps) RecoverUpgrade(ctx context.Context, id string, expected BrowserDatabaseVersion) (BrowserInstance, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	row, ok := store.index.Instances[id]
	if !ok {
		return row, ErrBrowserAppMissing
	}
	if !expected.matches(row) {
		return row, ErrAppGeneration
	}
	if row.PreviousReleaseID == "" || !validBrowserBackup(row.PreviousBackup) {
		return row, errors.New("no valid previous app version and backup are available")
	}
	db, err := store.databaseLocked(id)
	if err != nil {
		return row, err
	}
	db.mu.Lock()
	defer db.mu.Unlock()
	conn, err := db.connection(ctx)
	if err != nil {
		return row, err
	}
	defer conn.Close()
	if err = store.beginReplacementLocked(ctx, db, conn, row, "recovery"); err != nil {
		return row, err
	}
	if err = copyAppDatabase(ctx, conn, filepath.Join(db.directory, row.PreviousBackup), true); err != nil {
		return row, errors.Join(err, ErrBrowserAppRecovery)
	}
	old := row
	row.ReleaseID = row.PreviousReleaseID
	row.PreviousReleaseID = ""
	row.PreviousBackup = ""
	row.PendingUpgrade = false
	row.LibraryNote = ""
	row.Generation++
	row.Revision++
	row.CloudEnabled = false
	row.SpeechAutoplay = false
	if row.PixelModelID != "" {
		row.PixelModelRevision++
		row.PixelModelID = ""
	}
	row.Grants = []string{}
	if err = store.finishReplacementLocked(row); err != nil {
		return old, err
	}

	db.discardUploads()
	db.generation = row.Generation
	delete(store.ready, id)
	_ = os.Remove(filepath.Join(db.directory, old.PreviousBackup))
	return cloneBrowserInstance(row), nil
}
func (store *BrowserApps) Snapshot(ctx context.Context, id string) ([]byte, error) {
	store.mu.Lock()
	defer store.mu.Unlock()
	if _, pending := store.index.Replacements[id]; pending {
		return nil, ErrBrowserAppRecovery
	}
	db, err := store.databaseLocked(id)
	if err != nil {
		return nil, err
	}
	// Installed-copy exports are transient. The standalone developer preview
	// keeps its explicit Backup/Restore pair through AppDatabase instead.
	snapshot := filepath.Join(db.directory, "backup.sqlite")
	defer os.Remove(snapshot)
	if err = db.Backup(ctx); err != nil {
		return nil, err
	}
	return os.ReadFile(snapshot)
}
func (store *BrowserApps) Delete(id string) error {
	store.mu.Lock()
	defer store.mu.Unlock()
	if !validBrowserInstanceID(id) {
		return ErrBrowserAppMissing
	}
	if store.index.Deletions[id] {
		return store.cleanupDeletedLocked(id)
	}
	row, ok := store.index.Instances[id]
	if !ok {
		return ErrBrowserAppMissing
	}
	if db := store.databases[id]; db != nil {
		if err := db.Close(); err != nil {
			return err
		}
		delete(store.databases, id)
	}
	pending, replacing := store.index.Replacements[id]
	delete(store.index.Instances, id)
	delete(store.index.Replacements, id)
	store.index.Deletions[id] = true
	if err := store.saveLocked(); err != nil {
		store.index.Instances[id] = row
		delete(store.index.Deletions, id)
		if replacing {
			store.index.Replacements[id] = pending
		}
		return err
	}
	delete(store.ready, id)
	return store.cleanupDeletedLocked(id)
}
func (store *BrowserApps) Close() error {
	store.mu.Lock()
	defer store.mu.Unlock()
	var result error
	for _, db := range store.databases {
		if err := db.Close(); err != nil {
			result = err
		}
	}
	return result
}

// ImportDatabase validates a standalone SQLite snapshot before touching a copy.
// WAL-consistent exports come from Snapshot; arbitrary live database files may
// omit recent WAL changes and should not be used as backups.
func (store *BrowserApps) ImportDatabase(ctx context.Context, id string, expected BrowserDatabaseVersion, raw []byte) (BrowserInstance, error) {
	if len(raw) < 100 || len(raw) > appDatabaseBytes || string(raw[:16]) != "SQLite format 3\x00" {
		return BrowserInstance{}, errors.New("choose a SQLite snapshot exported by Cove (up to 16 MiB)")
	}
	staging, err := os.MkdirTemp(store.root, "restore-")
	if err != nil {
		return BrowserInstance{}, err
	}
	defer os.RemoveAll(staging)
	if err = os.WriteFile(filepath.Join(staging, "data.sqlite"), raw, 0600); err != nil {
		return BrowserInstance{}, err
	}
	check, err := OpenAppDatabase(staging)
	if err != nil {
		return BrowserInstance{}, err
	}
	var integrity string
	err = check.db.QueryRowContext(ctx, "PRAGMA integrity_check").Scan(&integrity)
	check.Close()
	if err != nil || integrity != "ok" {
		return BrowserInstance{}, errors.New("the database snapshot failed its integrity check")
	}
	store.mu.Lock()
	defer store.mu.Unlock()
	row, ok := store.index.Instances[id]
	if !ok {
		return row, ErrBrowserAppMissing
	}
	if !expected.matches(row) {
		return row, ErrAppGeneration
	}
	db, err := store.databaseLocked(id)
	if err != nil {
		return row, err
	}
	db.mu.Lock()
	defer db.mu.Unlock()
	conn, err := db.connection(ctx)
	if err != nil {
		return row, err
	}
	defer conn.Close()
	if err = store.beginReplacementLocked(ctx, db, conn, row, "import"); err != nil {
		return row, err
	}
	if err = copyAppDatabase(ctx, conn, filepath.Join(staging, "data.sqlite"), true); err != nil {
		return row, errors.Join(err, ErrBrowserAppRecovery)
	}
	old := row
	row.LibraryNote = ""
	row.Generation++
	row.Revision++
	row.Grants = []string{}
	row.CloudEnabled = false
	row.SpeechAutoplay = false
	if row.PixelModelID != "" {
		row.PixelModelRevision++
		row.PixelModelID = ""
	}
	if err = store.finishReplacementLocked(row); err != nil {
		return old, err
	}

	db.discardUploads()
	db.generation = row.Generation
	delete(store.ready, id)
	return cloneBrowserInstance(row), nil
}

// TransferIdentityPath keeps the host key outside any exportable App database.
func (store *BrowserApps) TransferIdentityPath() string {
	return filepath.Join(store.root, "transfer.seed")
}
