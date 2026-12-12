package appruntime

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func fixturePackage(t *testing.T, version string) *Package {
	t.Helper()
	raw, _ := json.Marshal(Manifest{Format: Format, Publisher: "personal", App: "notes", Name: "Notes", Version: version, Entry: "index.html", Capabilities: []string{"chat.attach"}})
	pkg, err := FromFiles(map[string][]byte{"manifest.json": raw, "index.html": []byte("<!doctype html><title>Notes</title>")})
	if err != nil {
		t.Fatal(err)
	}
	return pkg
}
func TestInstallUpdateRecoverAndIsolation(t *testing.T) {
	root := t.TempDir()
	store, err := persistence.OpenBrowserApps(root)
	if err != nil {
		t.Fatal(err)
	}
	service := New(store, nil, nil, nil)
	ctx := context.Background()
	install := func(version, target string) Installed {
		t.Helper()
		preview, err := service.Preview("owner", fixturePackage(t, version))
		if err != nil {
			t.Fatal(err)
		}
		row, err := service.Install(ctx, "owner", preview.ID, target, "Notes", nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		return row
	}
	first := install("1.0.0", "")
	second := install("1.0.0", "")
	step := [][]persistence.AppSQLStatement{{{SQL: "CREATE TABLE notes(text TEXT)"}}}
	migrate := func(app Installed, steps [][]persistence.AppSQLStatement) {
		t.Helper()
		_, err := service.RPC(ctx, "owner", app.ID, Request{Generation: app.Generation, Method: "sql.migrate", Steps: steps})
		if err != nil {
			t.Fatal(err)
		}
	}
	migrate(first, step)
	migrate(second, step)
	if _, err = service.RPC(ctx, "owner", first.ID, Request{Generation: first.Generation, Method: "sql.execute", Statement: persistence.AppSQLStatement{SQL: "INSERT INTO notes VALUES(?)", Params: []any{"retained"}}}); err != nil {
		t.Fatal(err)
	}
	updated := install("1.1.0", first.ID)
	if _, err = service.RPC(ctx, "owner", first.ID, Request{Generation: first.Generation, Method: "sql.query", Statement: persistence.AppSQLStatement{SQL: "SELECT * FROM notes"}}); err != persistence.ErrAppGeneration {
		t.Fatalf("stale page allowed: %v", err)
	}
	migrate(updated, append(step, []persistence.AppSQLStatement{{SQL: "ALTER TABLE notes ADD COLUMN label TEXT DEFAULT ''"}}))
	query := func(app Installed) int {
		t.Helper()
		out, err := service.RPC(ctx, "owner", app.ID, Request{Generation: app.Generation, Method: "sql.query", Statement: persistence.AppSQLStatement{SQL: "SELECT * FROM notes"}})
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := json.Marshal(out)
		var value struct{ Rows []map[string]any }
		if err = json.Unmarshal(raw, &value); err != nil {
			t.Fatal(err)
		}
		return len(value.Rows)
	}
	if query(updated) != 1 || query(second) != 0 {
		t.Fatal("update lost data or crossed instance boundary")
	}
	preview, _ := service.Preview("owner", fixturePackage(t, "1.0.0"))
	if _, err = service.Install(ctx, "owner", preview.ID, first.ID, "Notes", nil, nil); err == nil {
		t.Fatal("downgrade accepted")
	}
	if _, err = service.Install(ctx, "other", preview.ID, "", "Notes", nil, nil); err == nil {
		t.Fatal("preview owner mismatch accepted")
	}
	recovered, err := store.RecoverUpgrade(ctx, first.ID, persistence.BrowserDatabaseVersion{Generation: updated.Generation, ReleaseID: updated.ReleaseID})
	if err != nil {
		t.Fatal(err)
	}
	original, err := service.Describe(recovered)
	if err != nil {
		t.Fatal(err)
	}
	migrate(original, step)
	if query(original) != 1 || original.Manifest.Version != "1.0.0" {
		t.Fatal("recovery did not pair code with backup")
	}
	if err = store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = persistence.OpenBrowserApps(root)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service = New(store, nil, nil, nil)
	migrate(original, step)
	if query(original) != 1 {
		t.Fatal("reopen lost app data")
	}
	if err = store.Delete(second.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(filepath.Join(root, "instances", second.ID)); !os.IsNotExist(err) {
		t.Fatal("instance files retained after delete")
	}
}
func TestArchivePathsAndContract(t *testing.T) {
	pkg := fixturePackage(t, "1.0.0")
	raw, err := pkg.Archive()
	if err != nil {
		t.Fatal(err)
	}
	copy, err := ReadArchive(raw)
	if err != nil || copy.Digest() != pkg.Digest() {
		t.Fatal("archive changed package", err)
	}
	for _, name := range []string{"../escape.html", "/escape.html", "ui/../../escape.html", "ui\\escape.html"} {
		var buffer bytes.Buffer
		writer := zip.NewWriter(&buffer)
		for resource, raw := range pkg.Files {
			file, err := writer.Create(resource)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := file.Write(raw); err != nil {
				t.Fatal(err)
			}
		}
		file, err := writer.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := file.Write([]byte("bad")); err != nil {
			t.Fatal(err)
		}
		if err := writer.Close(); err != nil {
			t.Fatal(err)
		}
		if _, err = ReadArchive(buffer.Bytes()); err == nil || !strings.Contains(err.Error(), "unsafe") {
			t.Fatalf("unsafe archive path not rejected: %s: %v", name, err)
		}
	}
	input := Action{Name: "notes.add", Description: "Add a note", InputSchema: InputSchema{Type: "object", Properties: map[string]InputProperty{"text": {Type: "string"}}, Required: []string{"text"}}}
	if err = ValidateAction(input); err != nil {
		t.Fatal(err)
	}
	if err = ValidateInputs(input, map[string]any{"text": "ok"}); err != nil {
		t.Fatal(err)
	}
	if err = ValidateInputs(input, map[string]any{"text": true}); err == nil {
		t.Fatal("wrong input accepted")
	}
	if _, err = ValidateResult([]byte(`{"items":[{"label":"Note","content":"text"}]}`), Manifest{}); err != nil {
		t.Fatal(err)
	}
	if _, err = ValidateResult([]byte(`{"text":"ok","html":"<script>"}`), Manifest{}); err == nil {
		t.Fatal("arbitrary result accepted")
	}
}

func TestDatabaseExportImportInvalidatesPagesAndPreservesOtherCopy(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := New(store, nil, nil, nil)
	ctx := context.Background()
	preview, _ := service.Preview("owner", fixturePackage(t, "1.0.0"))
	app, err := service.Install(ctx, "owner", preview.ID, "", "Notes", []string{"chat.attach"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	steps := [][]persistence.AppSQLStatement{{{SQL: "CREATE TABLE notes(text TEXT)"}}}
	_, err = service.RPC(ctx, "owner", app.ID, Request{Generation: 1, Method: "sql.migrate", Steps: steps})
	if err != nil {
		t.Fatal(err)
	}
	db, _ := store.Database(app.ID, 1, true)
	db.SQL(ctx, 1, persistence.AppSQLStatement{SQL: "INSERT INTO notes VALUES('original')"}, false)
	snapshot, err := store.Snapshot(ctx, app.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.SQL(ctx, 1, persistence.AppSQLStatement{SQL: "DELETE FROM notes"}, false); err != nil {
		t.Fatal(err)
	}
	empty, err := db.SQL(ctx, 1, persistence.AppSQLStatement{SQL: "SELECT * FROM notes"}, true)
	if err != nil || len(empty.Rows) != 0 {
		t.Fatal("live database was not emptied", empty, err)
	}
	expected := persistence.BrowserDatabaseVersion{Generation: app.Generation, ReleaseID: app.ReleaseID}
	restored, err := store.ImportDatabase(ctx, app.ID, expected, snapshot)
	if err != nil {
		t.Fatal(err)
	}
	if restored.Generation != 2 || len(restored.Grants) != 0 || restored.CloudEnabled {
		t.Fatal("restore retained stale generation or grants")
	}
	if _, err = db.SQL(ctx, 1, persistence.AppSQLStatement{SQL: "SELECT * FROM notes"}, true); err != persistence.ErrAppGeneration {
		t.Fatal("old page survived restore")
	}
	out, err := db.SQL(ctx, 2, persistence.AppSQLStatement{SQL: "SELECT * FROM notes"}, true)
	if err != nil || len(out.Rows) != 1 || out.Rows[0]["text"] != "original" {
		t.Fatal("restore lost exported data", err)
	}
	expected.Generation = restored.Generation
	if _, err = store.ImportDatabase(ctx, app.ID, expected, []byte("not SQLite")); err == nil {
		t.Fatal("invalid backup accepted")
	}
}

func TestConsecutiveFailedUpdatesKeepLastWorkingRecoveryAcrossRestart(t *testing.T) {
	root := t.TempDir()
	store, err := persistence.OpenBrowserApps(root)
	if err != nil {
		t.Fatal(err)
	}
	service := New(store, nil, nil, nil)
	ctx := context.Background()
	install := func(version, target string) Installed {
		t.Helper()
		p, err := service.Preview("owner", fixturePackage(t, version))
		if err != nil {
			t.Fatal(err)
		}
		app, err := service.Install(ctx, "owner", p.ID, target, "Notes", nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		return app
	}
	first := install("1.0.0", "")
	steps := [][]persistence.AppSQLStatement{{{SQL: "CREATE TABLE notes(text TEXT)"}}}
	if _, err = service.RPC(ctx, "owner", first.ID, Request{Generation: 1, Method: "sql.migrate", Steps: steps}); err != nil {
		t.Fatal(err)
	}
	_, err = service.RPC(ctx, "owner", first.ID, Request{Generation: 1, Method: "sql.execute", Statement: persistence.AppSQLStatement{SQL: "INSERT INTO notes VALUES('saved')"}})
	if err != nil {
		t.Fatal(err)
	}
	bad := append(steps, []persistence.AppSQLStatement{{SQL: "ALTER TABLE missing ADD COLUMN label TEXT"}})
	for _, version := range []string{"1.1.0", "1.2.0"} {
		app := install(version, first.ID)
		if _, err = service.RPC(ctx, "owner", first.ID, Request{Generation: app.Generation, Method: "sql.migrate", Steps: bad}); err == nil {
			t.Fatal("bad migration accepted")
		}
		if err = store.Close(); err != nil {
			t.Fatal(err)
		}
		store, err = persistence.OpenBrowserApps(root)
		if err != nil {
			t.Fatal(err)
		}
		service = New(store, nil, nil, nil)
	}
	defer store.Close()
	current, err := store.Instance(first.ID)
	if err != nil {
		t.Fatal(err)
	}
	restored, err := store.RecoverUpgrade(ctx, first.ID, persistence.BrowserDatabaseVersion{Generation: current.Generation, ReleaseID: current.ReleaseID})
	if err != nil {
		t.Fatal(err)
	}
	release, err := store.Release(restored.ReleaseID)
	if err != nil || release.Version != "1.0.0" {
		t.Fatal("lost last working version", release, err)
	}
	if _, err = service.RPC(ctx, "owner", first.ID, Request{Generation: restored.Generation, Method: "sql.migrate", Steps: steps}); err != nil {
		t.Fatal(err)
	}
	db, _ := store.Database(first.ID, restored.Generation, true)
	result, err := db.SQL(ctx, restored.Generation, persistence.AppSQLStatement{SQL: "SELECT * FROM notes"}, true)
	if err != nil || len(result.Rows) != 1 {
		t.Fatal("lost saved data", err)
	}
	// Once a new migration succeeds, the next update should protect that version.
	next := install("2.0.0", first.ID)
	if _, err = service.RPC(ctx, "owner", first.ID, Request{Generation: next.Generation, Method: "sql.migrate", Steps: append(steps, []persistence.AppSQLStatement{{SQL: "ALTER TABLE notes ADD COLUMN label TEXT"}})}); err != nil {
		t.Fatal(err)
	}
	latest := install("2.1.0", first.ID)
	prev, _ := store.Release(latest.PreviousReleaseID)
	if prev.Version != "2.0.0" {
		t.Fatal("successful upgrade was not promoted")
	}
}

func TestDeletingAppAlsoDeletesItsHostModelHistory(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	store, err := persistence.OpenBrowserApps(filepath.Join(root, "apps"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	core, err := persistence.OpenSQLite(filepath.Join(root, "core.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	tasks, err := persistence.OpenAppRuntimeTasks(core, filepath.Join(root, "tasks.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer tasks.CloseTasks()
	service := New(store, tasks, nil, nil)
	preview, _ := service.Preview("owner", fixturePackage(t, "1.0.0"))
	app, err := service.Install(ctx, "owner", preview.ID, "", "Notes", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	owner := "browser:" + app.ID
	if err = tasks.BeginAppTask(ctx, owner, "task", "fingerprint", `{"prompt":"test input"}`); err != nil {
		t.Fatal(err)
	}
	if err = tasks.FinishAppTask(ctx, owner, "task", "completed", "test result", ""); err != nil {
		t.Fatal(err)
	}
	if err = service.Delete(ctx, app.ID); err != nil {
		t.Fatal(err)
	}
	if _, found, err := tasks.FindAppTask(ctx, owner, "task"); err != nil || found {
		t.Fatal("deleted app history retained", err)
	}
}

func TestCancelBeforeDatabaseStartupAndStaleGeneration(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := New(store, nil, nil, nil)
	preview, _ := service.Preview("owner", fixturePackage(t, "1.0.0"))
	app, err := service.Install(t.Context(), "owner", preview.ID, "", "Notes", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.RPC(t.Context(), "owner", app.ID, Request{Generation: app.Generation, Method: "ai.cancel"}); err != nil {
		t.Fatal("cancel required a startup migration", err)
	}
	if _, err := service.RPC(t.Context(), "owner", app.ID, Request{Generation: 0, Method: "ai.cancel"}); err != persistence.ErrAppGeneration {
		t.Fatal("stale cancellation admitted", err)
	}
}
func TestFailedCopyDeletionPreservesHostHistory(t *testing.T) {
	root := t.TempDir()
	appRoot := filepath.Join(root, "apps")
	store, err := persistence.OpenBrowserApps(appRoot)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	core, err := persistence.OpenSQLite(filepath.Join(root, "core.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	tasks, err := persistence.OpenAppRuntimeTasks(core, filepath.Join(root, "tasks.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer tasks.CloseTasks()
	service := New(store, tasks, nil, nil)
	preview, _ := service.Preview("owner", fixturePackage(t, "1.0.0"))
	app, err := service.Install(t.Context(), "owner", preview.ID, "", "Notes", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	owner := "browser:" + app.ID
	if err := tasks.BeginAppTask(t.Context(), owner, "task", "frozen", "{}"); err != nil {
		t.Fatal(err)
	}
	if err := tasks.FinishAppTask(t.Context(), owner, "task", "completed", "retained", ""); err != nil {
		t.Fatal(err)
	}
	moved := appRoot + "-moved"
	if err := os.Rename(appRoot, moved); err != nil {
		t.Fatal(err)
	}
	if err := service.Delete(t.Context(), app.ID); err == nil {
		t.Fatal("expected registry failure")
	}
	if err := os.Rename(moved, appRoot); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Instance(app.ID); err != nil {
		t.Fatal("failed deletion lost copy", err)
	}
	task, found, err := tasks.FindAppTask(t.Context(), owner, "task")
	if err != nil || !found || task.Result != "retained" {
		t.Fatal("failed deletion lost task history", task, err)
	}
	if err := service.Delete(t.Context(), app.ID); err != nil {
		t.Fatal(err)
	}
}

func TestNamedRolesStayWithCopyAndResolveAtAdmission(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	s := New(store, nil, nil, nil)
	preview, err := s.Preview("owner", fixturePackage(t, "1.0.0"))
	if err != nil {
		t.Fatal(err)
	}
	app, err := s.Install(t.Context(), "owner", preview.ID, "", "Notes", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	roles := []persistence.BrowserModelRole{
		{ID: "pro", ProviderID: "first", ModelID: "alpha", SpeechModelID: "kitten-nano-en", VoiceID: "expr-voice-2-f"},
		{ID: "con", ProviderID: "second", ModelID: "beta", SpeechModelID: "melo-zh-en"},
	}
	app, err = s.Configure(app.ID, app.Revision, app.Name, true, nil, false, "default", "chat", roles)
	if err != nil {
		t.Fatal(err)
	}
	for _, role := range roles {
		target, err := s.modelTarget(t.Context(), app, role.ID)
		if err != nil || target.ProviderID != role.ProviderID || target.ModelID != role.ModelID {
			t.Fatalf("role %s target %v, error %v", role.ID, target, err)
		}
	}
	if _, err := s.modelTarget(t.Context(), app, "missing"); err == nil {
		t.Fatal("unknown role used the default model")
	}
	if err := validateModelRoles([]persistence.BrowserModelRole{roles[0], roles[0]}); err == nil {
		t.Fatal("duplicate role accepted")
	}
	invalid := roles[0]
	invalid.VoiceID = "missing"
	if err := validateModelRoles([]persistence.BrowserModelRole{invalid}); err == nil {
		t.Fatal("unknown voice accepted")
	}
	roles[0].ModelID = "changed"
	row, err := store.Instance(app.ID)
	if err != nil || row.ModelRoles[0].ModelID != "alpha" {
		t.Fatal("role mutation leaked into stored copy")
	}
}

func TestLocalOnlyTextRejectsIneligibleTargetsBeforeAdmission(t *testing.T) {
	ctx := t.Context()
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := New(store, nil, nil, nil)
	grants := []string{"ai.generate"}
	manifest, err := json.Marshal(Manifest{
		Format: Format, Publisher: "personal", App: "notes", Name: "Notes",
		Version: "1.0.0", Entry: "index.html", Capabilities: grants,
	})
	if err != nil {
		t.Fatal(err)
	}
	pkg, err := FromFiles(map[string][]byte{"manifest.json": manifest, "index.html": []byte("<title>Notes</title>")})
	if err != nil {
		t.Fatal(err)
	}
	preview, err := service.Preview("owner", pkg)
	if err != nil {
		t.Fatal(err)
	}
	cloud := true
	app, err := service.Install(ctx, "owner", preview.ID, "", "Notes", grants, &cloud)
	if err != nil {
		t.Fatal(err)
	}
	for _, fixture := range []struct {
		name   string
		target persistence.ActiveModelTarget
	}{
		{"external provider", persistence.ActiveModelTarget{ProviderID: "external", ModelID: "chat-model"}},
		{"local embedding model", persistence.ActiveModelTarget{ProviderID: localmodels.ProviderID, ModelID: localmodels.EmbeddingID}},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			target := fixture.target
			app, err = service.Configure(app.ID, app.Revision, app.Name, true, grants, true, target.ProviderID, target.ModelID, nil)
			if err != nil {
				t.Fatal(err)
			}
			_, err = service.RPC(ctx, "owner", app.ID, Request{
				Method: "ai.generateLocal", Generation: app.Generation, Prompt: "A line in the tavern",
				ID: "preview-fixture-job", ExpectedTarget: &target,
				Approved: true, Destination: "https://example.test/v1",
			})
			if err == nil || !strings.Contains(err.Error(), "managed on-device model") {
				t.Fatalf("local-only request reached model execution without a managed chat model: %v", err)
			}
		})
	}
	stale := app
	app, err = service.Configure(app.ID, app.Revision, "Renamed Notes", true, grants, true, app.ProviderID, app.ModelID, nil)
	if err != nil || stale.Generation != app.Generation || stale.Revision == app.Revision {
		t.Fatalf("Expected a settings-only change: %v", err)
	}
	for _, method := range []string{"sql.query", "ai.generate"} {
		_, err := service.RPCInLocalView(ctx, ctx, "owner", app.ID, Request{
			Method: method, Generation: stale.Generation, Revision: stale.Revision,
		})
		if !errors.Is(err, persistence.ErrAppGeneration) {
			t.Fatalf("%s accepted the old view revision: %v", method, err)
		}
	}
}
