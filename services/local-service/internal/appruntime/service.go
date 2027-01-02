package appruntime

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/healthsync"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/providerconfig"
)

// Service coordinates local installation and admission. Persistence owns files
// and SQL; Chat continues to own all model execution and settlement.
type Service struct {
	transfers      healthsync.Manager
	Store          *persistence.BrowserApps
	Tasks          *persistence.AppRuntimeTasks
	Chat           *chat.Service
	Providers      *providerconfig.Service
	previewMu      sync.Mutex
	previews       map[string]packagePreview
	activity       libraryActivity
	catalog        updateCatalog
	chatDispatches sync.Map // copy ID -> *chatDispatch
	tablePositions sync.Map // immutable release ID -> index of a direct table declaration, or -1
}
type Installed struct {
	PublisherKey string `json:"publisherKey,omitempty"`
	persistence.BrowserInstance
	Manifest       Manifest `json:"manifest"`
	AssistantGuide string   `json:"assistantGuide,omitempty"`
}

func New(store *persistence.BrowserApps, tasks *persistence.AppRuntimeTasks, model *chat.Service, providers *providerconfig.Service) *Service {
	return &Service{Store: store, Tasks: tasks, Chat: model, Providers: providers, previews: map[string]packagePreview{}}
}

var errUnreadableManifest = errors.New("unreadable installed manifest")

func (s *Service) Describe(row persistence.BrowserInstance) (Installed, error) {
	release, err := s.Store.Release(row.ReleaseID)
	if err != nil {
		return Installed{}, err
	}
	var manifest Manifest
	if err := decodeStrict(release.Manifest, &manifest); err != nil {
		return Installed{}, fmt.Errorf("%w: %w", errUnreadableManifest, err)
	}
	manifest.Accepts = s.installedInputs(row.ReleaseID, manifest.Accepts)
	row.LibraryNote = "" // Library captions are host-only and never part of app context.
	app := Installed{PublisherKey: release.PublisherKey, BrowserInstance: row, Manifest: manifest}
	// Optional presentation data must not block inventory or repair operations.
	app.AssistantGuide, _ = s.ReadAssistantGuide(app)
	return app, nil
}

// ReadAssistantGuide is strict when preparing context to share with a model.
func (s *Service) ReadAssistantGuide(app Installed) (string, error) {
	if app.Manifest.Assistant == nil {
		return "", nil
	}
	raw, err := s.Resource(app.ReleaseID, app.Manifest.Assistant.Guide)
	if err != nil || len(raw) > 8192 || !utf8.Valid(raw) {
		return "", errors.New("App author guide is unavailable; reinstall or update this app")
	}
	return string(raw), nil
}
func (s *Service) List() ([]Installed, error) {
	rows := []Installed{}
	for _, row := range s.Store.List() {
		item, err := s.Describe(row)
		if errors.Is(err, errUnreadableManifest) {
			// A newer package must not hide unrelated copies or block their updates.
			continue
		}
		if err != nil {
			return nil, err
		}
		rows = append(rows, item)
	}
	return rows, nil
}
func newer(next, old string) bool {
	a, b := strings.Split(next, "."), strings.Split(old, ".")
	for i := range 3 {
		av, _ := strconv.ParseUint(a[i], 10, 32)
		bv, _ := strconv.ParseUint(b[i], 10, 32)
		if av != bv {
			return av > bv
		}
	}
	return false
}
func installedSchema(pkg *Package) ([][]persistence.AppSQLStatement, error) {
	raw, ok := pkg.Files["cove-startup.json"]
	if !ok {
		return nil, nil
	}
	var meta struct {
		Format string                          `json:"format"`
		Steps  [][]persistence.AppSQLStatement `json:"steps"`
	}
	if len(raw) > 256<<10 || decodeStrict(raw, &meta) != nil || meta.Format != "cove.startup/1" || len(meta.Steps) == 0 {
		return nil, errors.New("invalid Mini App startup schema")
	}
	return meta.Steps, nil
}

func validGrants(manifest Manifest, grants []string) error {
	seen := map[string]bool{}
	for _, grant := range grants {
		if seen[grant] || !slices.Contains(manifest.Capabilities, grant) {
			return errors.New("grant was not requested by this app")
		}
		seen[grant] = true
	}
	return nil
}
func (s *Service) Install(ctx context.Context, owner, preview, target, name string, grants []string, cloud *bool) (Installed, error) {
	s.LockCopyChange(target)
	defer s.Store.Changes.Unlock()
	pending, err := s.pendingPreview(owner, preview)
	if err != nil {
		return Installed{}, err
	}
	pkg := pending.pkg
	if err := validGrants(pkg.Manifest, grants); err != nil {
		return Installed{}, err
	}
	if strings.TrimSpace(name) == "" {
		name = pkg.Manifest.Name
	}
	if !utf8.ValidString(name) || utf8.RuneCountInString(name) > 120 {
		return Installed{}, errors.New("choose an app copy name up to 120 characters")
	}
	if target != "" {
		row, err := s.Store.Instance(target)
		if err != nil {
			return Installed{}, err
		}
		if !pending.review.matchesCopy(row) {
			return Installed{}, ErrReviewChanged
		}
		old, err := s.Describe(row)
		if err != nil {
			return Installed{}, err
		}
		if old.Manifest.Publisher != pkg.Manifest.Publisher || old.Manifest.App != pkg.Manifest.App {
			return Installed{}, errors.New("choose a copy of this app")
		}
		if old.PublisherKey != "" && old.PublisherKey != pkg.PublisherKey {
			return Installed{}, errors.New("this update is not signed by the installed app key. A separate copy also requires an unused version for this publisher and app")
		}
		if pkg.Manifest.Version == old.Manifest.Version {
			release, err := s.Store.Release(row.ReleaseID)
			if err != nil {
				return Installed{}, err
			}
			if release.Digest != pkg.Digest() {
				return Installed{}, errors.New("this version has different contents; increase the app version")
			}
			s.DiscardPreview(owner, preview)
			return old, nil
		}
		if !newer(pkg.Manifest.Version, old.Manifest.Version) {
			return Installed{}, errors.New("updates must increase the version; restore a backup to recover an older version")
		}
	}
	steps, err := installedSchema(pkg)
	if err != nil {
		return Installed{}, err
	}
	// Beta 26 strictly decodes every registry manifest when listing copies.
	// Only project the index. The package, digest and signature stay intact.
	index := pkg.Manifest
	index.Accepts = registryInputs(index.Accepts)
	raw, err := json.Marshal(index)
	if err != nil {
		return Installed{}, err
	}
	release, err := s.Store.SaveRelease(persistence.BrowserRelease{PublisherKey: pkg.PublisherKey, Publisher: pkg.Manifest.Publisher, App: pkg.Manifest.App, Version: pkg.Manifest.Version, Digest: pkg.Digest(), Manifest: raw, HasWasm: pkg.HasWasm}, pkg.Files)
	if err != nil {
		return Installed{}, err
	}
	var row persistence.BrowserInstance
	if target == "" {
		row, err = s.Store.Create(release.ID, name, grants, cloud != nil && *cloud)
	} else {
		row, err = s.Store.Upgrade(ctx, target, release.ID, grants, cloud)
	}
	if err != nil {
		return Installed{}, err
	}
	if target != "" {
		s.transfers.Revoke(target)
	}
	if target != "" && s.Chat != nil {
		s.Chat.RevokeBrowserAppSpeech(ctx, target)
	}
	if len(steps) > 0 && row.Enabled {
		// Only the locally reviewed release supplies these statements. No
		// phone request can install, alter or advance the schema.
		db, prepareErr := s.Store.Database(row.ID, row.Generation, false)
		if prepareErr == nil {
			prepareErr = db.PrepareInstalledSchema(ctx, row.Generation, steps)
		}
		if prepareErr == nil {
			prepareErr = s.Store.MarkReady(row.ID, row.Generation)
		}
		if prepareErr == nil {
			row.PendingUpgrade = false
		} else if target == "" {
			// The new copy has never been exposed outside the lifecycle lock.
			if cleanupErr := s.Store.Delete(row.ID); cleanupErr != nil {
				return Installed{}, errors.Join(prepareErr, cleanupErr)
			}
			return Installed{}, prepareErr
		}
		// Updates that need a migration retain the normal recovery path.
	}
	s.DiscardPreview(owner, preview)
	return s.Describe(row)
}
func (s *Service) Configure(id string, revision uint64, name string, enabled bool, grants []string, cloud bool, providerID, modelID string, roles []persistence.BrowserModelRole) (Installed, error) {
	s.LockCopyChange(id)
	defer s.Store.Changes.Unlock()
	row, err := s.Store.Instance(id)
	if err != nil {
		return Installed{}, err
	}
	app, err := s.Describe(row)
	if err != nil {
		return Installed{}, err
	}
	if err = validGrants(app.Manifest, grants); err != nil {
		return Installed{}, err
	}
	if strings.TrimSpace(name) == "" || utf8.RuneCountInString(name) > 120 {
		return Installed{}, errors.New("choose a name up to 120 characters")
	}
	if roles != nil {
		if err := validateModelRoles(roles); err != nil {
			return Installed{}, err
		}
		row.ModelRoles = roles
	}
	row.Name = name
	row.Enabled = enabled
	row.Grants = grants
	row.CloudEnabled = cloud
	row.ProviderID = providerID
	row.ModelID = modelID
	row, err = s.Store.Configure(row, revision)
	if err != nil {
		return Installed{}, err
	}
	s.transfers.Revoke(id)
	if s.Chat != nil {
		s.Chat.RevokeBrowserAppSpeech(context.Background(), id)
	}
	return s.Describe(row)
}
func (s *Service) Check(id string, generation uint64, capability string) (Installed, error) {
	row, err := s.Store.Instance(id)
	if err != nil {
		return Installed{}, err
	}
	if row.Generation != generation {
		return Installed{}, persistence.ErrAppGeneration
	}
	if !row.Enabled {
		return Installed{}, persistence.ErrBrowserAppDisabled
	}
	app, err := s.Describe(row)
	if err != nil {
		return Installed{}, err
	}
	if capability != "" && (!HasCapability(app.Manifest, capability) || !slices.Contains(row.Grants, capability)) {
		return Installed{}, fmt.Errorf("allow %s in this app's settings", capability)
	}
	return app, nil
}

type Request struct {
	Receipt        uint64                          `json:"receipt,omitempty"`
	Role           string                          `json:"role,omitempty"`
	ExpectedTarget *persistence.ActiveModelTarget  `json:"expectedTarget,omitempty"`
	Revision       uint64                          `json:"revision,omitempty"`
	Generation     uint64                          `json:"generation"`
	Method         string                          `json:"method"`
	Media          *persistence.AppMediaRequest    `json:"media,omitempty"`
	Statement      persistence.AppSQLStatement     `json:"statement,omitempty"`
	Statements     []persistence.AppSQLStatement   `json:"statements,omitempty"`
	Steps          [][]persistence.AppSQLStatement `json:"steps,omitempty"`
	Prompt         string                          `json:"prompt,omitempty"`
	ID             string                          `json:"id,omitempty"`
	Approved       bool                            `json:"approved,omitempty"`
	Destination    string                          `json:"destination,omitempty"`
	viewLifetime   context.Context
}

// RPCInLocalView binds the request to the open view and admits model work only
// on device, using the same execution path as other App requests.
func (s *Service) RPCInLocalView(ctx, lifetime context.Context, owner, id string, in Request) (any, error) {
	in.viewLifetime = lifetime
	if in.Method == "ai.generate" || in.Method == "ai.generateLocal" {
		in.Method = "ai.generateLocal"
	}
	return s.RPC(ctx, owner, id, in)
}

func (in Request) checkLocalView(app Installed) error {
	if in.viewLifetime == nil {
		return nil
	}
	if err := in.viewLifetime.Err(); err != nil {
		return err
	}
	if app.Revision != in.Revision {
		return persistence.ErrAppGeneration
	}
	return nil
}

func (s *Service) RPC(ctx context.Context, owner, id string, in Request) (any, error) {
	if in.Method == "ai.generate" || in.Method == "ai.generateLocal" {
		return s.generate(ctx, owner, id, in)
	}
	// Admission and SQL execution share the lifecycle fence. A deleted or upgraded
	// copy cannot continue through a previously obtained database pointer.
	s.Store.Changes.Lock()
	defer s.Store.Changes.Unlock()
	app, err := s.Check(id, in.Generation, "")
	if err != nil {
		return nil, err
	}
	if err = in.checkLocalView(app); err != nil {
		return nil, err
	}
	if in.Method == "health.start" || in.Method == "health.status" || in.Method == "health.finish" {
		if in.viewLifetime != nil || owner == "" || len(in.ID) != 36 || in.Revision != app.Revision || app.CloudEnabled {
			return nil, errors.New("use an active local-only App to receive a transfer")
		}
		session := healthsync.Session{Owner: owner, Instance: id, Request: in.ID, Revision: in.Revision, Generation: in.Generation}
		switch in.Method {
		case "health.start":
			if !in.Approved {
				return nil, errors.New("approve the transfer in Cove")
			}
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			pairing, err := s.transfers.Start(session, s.Store.TransferIdentityPath())
			if err == nil && ctx.Err() != nil {
				// Cancellation during Wi-Fi setup must not strand an unowned receiver.
				_, _ = s.transfers.Finish(session, false, 0)
				return nil, ctx.Err()
			}
			return pairing, err
		case "health.status":
			return s.transfers.Status(session)
		default:
			return s.transfers.Finish(session, in.Approved, in.Receipt)
		}
	}
	if isHostReview(in.Method) {
		err := s.CheckHostReview(id, in.Generation, in.Revision, in.Method)
		return map[string]bool{"ok": err == nil}, err
	}
	if capability, ok := hostToolCapability(in.Method); ok {
		_, err := s.Check(id, in.Generation, capability)
		return map[string]bool{"ok": err == nil}, err
	}
	if in.Method == "chat.attach" {
		_, err := s.Check(id, in.Generation, "chat.attach")
		return map[string]bool{"ok": err == nil}, err
	}
	if in.Method == "ai.cancel" {
		if s.Chat != nil {
			s.Chat.StopAppTask("browser:"+id, "")
		}
		return map[string]bool{"ok": true}, nil
	}
	db, err := s.Store.Database(id, in.Generation, in.Method != "sql.migrate")
	if err != nil {
		return nil, err
	}
	switch in.Method {
	case "media.usage", "media.get", "media.put", "media.remove":
		if in.viewLifetime != nil {
			return nil, errors.New("open this Mini App on your Mac to access its photo library")
		}
		return db.Media(ctx, in.Generation, in.Method, in.Media, "")
	case "sql.dataVersion":
		return db.DataVersion(ctx, in.Generation)
	case "sql.query", "sql.execute":
		return db.SQL(ctx, in.Generation, in.Statement, in.Method == "sql.query")
	case "sql.transaction":
		err = db.Transaction(ctx, in.Generation, in.Statements)
		return map[string]bool{"ok": err == nil}, err
	case "sql.migrate":
		value, err := db.Migrate(ctx, in.Generation, in.Steps)
		if err == nil {
			err = s.Store.MarkReady(id, in.Generation)
		}
		if err != nil {
			s.activity.recordFailure(id, in.Generation)
		}
		return value, err
	default:
		return nil, errors.New("unsupported app operation")
	}
}
func (s *Service) modelTarget(ctx context.Context, app Installed, roleID string) (persistence.ActiveModelTarget, error) {
	if roleID != "" {
		role, err := app.ModelRole(roleID)
		if err != nil {
			return persistence.ActiveModelTarget{}, err
		}
		if role.ProviderID != "" {
			return persistence.ActiveModelTarget{ProviderID: role.ProviderID, ModelID: role.ModelID}, nil
		}
	}
	if app.ProviderID == "" && app.ModelID == "" && s.Chat != nil {
		return s.Chat.FirstActiveModel(ctx)
	}
	if app.ProviderID == "" || app.ModelID == "" {
		return persistence.ActiveModelTarget{}, errors.New("choose a Chat model or a complete model override in App settings")
	}
	return persistence.ActiveModelTarget{ProviderID: app.ProviderID, ModelID: app.ModelID}, nil
}

func (s *Service) generate(ctx context.Context, owner, id string, in Request) (any, error) {
	localOnly := in.Method == "ai.generateLocal"
	app, err := s.Check(id, in.Generation, "ai.generate")
	if err != nil {
		return nil, err
	}
	if err = in.checkLocalView(app); err != nil {
		return nil, err
	}
	if in.Role != "" && app.Revision != in.Revision {
		return nil, errors.New("App roles changed; reopen the request")
	}
	target, err := s.modelTarget(ctx, app, in.Role)
	if err != nil {
		return nil, err
	}
	if localOnly && (target.ProviderID != localmodels.ProviderID || !localmodels.IsChatModel(target.ModelID)) {
		return nil, errors.New("choose a managed on-device model in Chat or App settings")
	}
	// A local view may omit a target, but a supplied approval still pins it.
	if (in.viewLifetime == nil && in.ExpectedTarget == nil && (app.ProviderID == "" || in.Role != "" || localOnly)) ||
		(in.ExpectedTarget != nil && *in.ExpectedTarget != target) {
		return nil, errors.New("model selection changed; request generation again")
	}
	if s.Chat == nil || s.Providers == nil || s.Tasks == nil {
		return nil, errors.New("model execution unavailable")
	}
	if len(in.Prompt) == 0 || len(in.Prompt) > 32<<10 || len(in.ID) < 16 || len(in.ID) > 80 {
		return nil, errors.New("invalid model request")
	}
	profile, _, err := s.Providers.Resolve(ctx, target.ProviderID)
	if err != nil {
		return nil, err
	}
	local := profile.ID == localmodels.ProviderID // Chat also validates the managed model and resolved provider.
	if localOnly && !local {
		return nil, errors.New("local-only generation cannot use an external model")
	}
	if !local && (!app.CloudEnabled || !in.Approved || in.Destination != profile.Endpoint) {
		return nil, errors.New("review and approve this model destination in Cove")
	}
	frozen, _ := json.Marshal(map[string]any{"prompt": in.Prompt, "provider": profile.ID, "model": target.ModelID, "destination": profile.Endpoint})
	fingerprint := sha256.Sum256(frozen)
	return s.Chat.StartAppTask(ctx, chat.AppTaskInput{InstanceChanges: &s.Store.Changes, ViewLifetime: in.viewLifetime, BrowserOwner: owner, Instance: "browser:" + id, ID: in.ID, Fingerprint: hex.EncodeToString(fingerprint[:]), Request: string(frozen), Prompt: in.Prompt, ProviderID: profile.ID, ModelID: target.ModelID, Destination: profile.Endpoint, LocalOnly: local}, func() error {
		current, err := s.Check(id, in.Generation, "ai.generate")
		if err != nil {
			return err
		}
		if err = in.checkLocalView(current); err != nil {
			return err
		}
		currentTarget, err := s.modelTarget(ctx, current, in.Role)
		if err != nil {
			return err
		}
		if currentTarget != target || (in.Role != "" && current.Revision != in.Revision) || (!local && !current.CloudEnabled) {
			return errors.New("model access changed; review the destination again")
		}
		return nil
	})
}
func (s *Service) Package(releaseID string) (*Package, error) {
	dir, err := s.Store.ReleaseDirectory(releaseID)
	if err != nil {
		return nil, err
	}
	pkg, err := LoadDirectory(dir)
	if err == nil {
		pkg.ResourceID = releaseID
	}
	return pkg, err
}

// Snapshot fences local storage, then returns bytes without holding a lifecycle
// lock while an HTTP adapter writes to a potentially slow download client.
func (s *Service) Snapshot(ctx context.Context, id string) ([]byte, error) {
	s.Store.Changes.Lock()
	defer s.Store.Changes.Unlock()
	return s.Store.Snapshot(ctx, id)
}

func (s *Service) Export(id string) ([]byte, error) {
	row, err := s.Store.Instance(id)
	if err != nil {
		return nil, err
	}
	pkg, err := s.Package(row.ReleaseID)
	if err != nil {
		return nil, err
	}
	return pkg.Archive()
}

// Resource bytes are read only from an already validated immutable release.
func (s *Service) Resource(releaseID, name string) ([]byte, error) {
	if !safeResource(name) || name == "manifest.json" {
		return nil, os.ErrNotExist
	}
	return s.releaseFile(releaseID, name)
}

func (s *Service) releaseFile(releaseID, name string) ([]byte, error) {
	dir, err := s.Store.ReleaseDirectory(releaseID)
	if err != nil {
		return nil, err
	}
	return os.ReadFile(dir + "/" + name)
}

// Delete cancels and settles in Chat before removing host-owned task data and
// the instance files. The lifecycle fence rejects a concurrent new admission.
func (s *Service) Delete(ctx context.Context, id string) error {
	s.LockCopyChange(id)
	defer s.Store.Changes.Unlock()
	if _, err := s.Store.Instance(id); err != nil && !errors.Is(err, persistence.ErrBrowserAppMissing) {
		return err
	}
	owner := "browser:" + id
	if s.Chat != nil {
		s.Chat.StopAppTask(owner, "")
		s.Chat.RevokeBrowserAppSpeech(ctx, id)
	}
	s.transfers.Revoke(id)
	if err := s.Store.Delete(id); err != nil && !errors.Is(err, persistence.ErrBrowserAppMissing) {
		return err
	}
	if s.Tasks != nil {
		rows, err := s.Tasks.ListRuntimeTasks(ctx, owner)
		if err != nil {
			return err
		}
		if s.Chat != nil {
			for _, row := range rows {
				if s.Chat.ProjectAppTask(owner, row).PendingSave {
					if err := s.Chat.DiscardAppTaskResult(ctx, owner, row.ID); err != nil {
						return err
					}
				}
			}
		}
		return s.Tasks.DeleteRuntimeTasks(ctx, owner)
	}
	return nil
}
