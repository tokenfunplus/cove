package appruntime

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

const phoneTestMigration = `{"method":"sql.migrate","steps":[[{"sql":"CREATE TABLE notes(body TEXT)"}]]}`

func phoneFixture(t *testing.T, names ...string) (*Service, []PhoneCopy) {
	t.Helper()
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	service := New(store, nil, nil, nil)
	pkg, err := FromFiles(map[string][]byte{
		"manifest.json": []byte(`{"format":"cove.browser-app/1","publisher":"personal","app":"notes",
			"name":"Notes","version":"1.0.0","entry":"index.html","views":{"page":"page.html","panel":"panel.html"},
			"assistant":{"guide":"guide.md"}}`),
		"index.html":      []byte("<title>Default</title>"),
		"panel.html":      []byte("<title>Panel</title>"),
		"page.html":       []byte(`<title>Notes</title><script src="app.js"></script>`),
		"app.js":          []byte("document.title = 'My notes'"),
		"guide.md":        []byte("Desktop assistant guide"),
		"readme.md":       []byte("Package documentation"),
		"music/track.mp3": bytes.Repeat([]byte("audio"), 40000),
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range names {
		preview, err := service.Preview("owner", pkg)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := service.Install(t.Context(), "owner", preview.ID, "", name, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	copies := service.PhoneCopies()
	if len(copies) != len(names) {
		t.Fatalf("got %d eligible copies, want %d", len(copies), len(names))
	}
	return service, copies
}

func openPhoneFixtureOnMac(t *testing.T, service *Service, c PhoneCopy) {
	t.Helper()
	var req Request
	if err := json.Unmarshal([]byte(phoneTestMigration), &req); err != nil {
		t.Fatal(err)
	}
	req.Generation = c.Generation
	if _, err := service.RPC(t.Context(), "owner", c.ID, req); err != nil {
		t.Fatal(err)
	}
}

func TestCancelledHealthStartCannotAcquireReceiver(t *testing.T) {
	service, copies := phoneFixture(t, "Diary")
	c := copies[0]
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	_, err := service.RPC(ctx, "owner", c.ID, Request{
		Method: "health.start", Generation: c.Generation, Revision: c.Revision,
		ID: "11111111-1111-4111-8111-111111111111", Approved: true,
	})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled start returned %v", err)
	}
}

func TestPhoneBundleIncludesOnlyPageResourcesAndSDK(t *testing.T) {
	service, copies := phoneFixture(t, "Notes")
	c := copies[0]
	page, err := service.PhonePage(t.Context(), c, false, PhoneModels{})
	if err != nil {
		t.Fatal(err)
	}
	r, err := gzip.NewReader(bytes.NewReader(page.Bundle))
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	var bundle phoneBundle
	if err := json.NewDecoder(r).Decode(&bundle); err != nil {
		t.Fatal(err)
	}
	pkg, err := service.Package(c.Release)
	if err != nil {
		t.Fatal(err)
	}
	if bundle.Entry != "page.html" || len(bundle.SDK) == 0 || !bytes.Equal(bundle.SDK, sdkSource()) {
		t.Fatal("expected the configured page and bundled SDK")
	}
	if len(bundle.Files) != 3 || !bytes.Equal(bundle.Files["music/track.mp3"], pkg.Files["music/track.mp3"]) || !bytes.Equal(bundle.Files["page.html"], pkg.Files["page.html"]) ||
		!bytes.Equal(bundle.Files["app.js"], pkg.Files["app.js"]) {
		t.Fatal("expected only page.html and app.js in the phone bundle")
	}
}

func TestPhoneExcludesDesktopWasmReleases(t *testing.T) {
	service, copies := phoneFixture(t, "Notes")
	pkg, err := FromFiles(map[string][]byte{
		"manifest.json": []byte(`{"format":"cove.browser-app/1","publisher":"personal","app":"compiled","name":"Compiled","version":"1.0.0","entry":"index.html"}`),
		"index.html":    []byte(`<script type="module">import "./app.wasm?cove-bytes"</script>`),
		"app.wasm":      []byte("\x00asm\x01\x00\x00\x00"),
	})
	if err != nil {
		t.Fatal(err)
	}
	preview, err := service.Preview("owner", pkg)
	if err != nil {
		t.Fatal(err)
	}
	row, err := service.Install(t.Context(), "owner", preview.ID, "", "Compiled", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if got := service.PhoneCopies(); len(got) != 1 || got[0] != copies[0] {
		t.Error("pairing must offer only the compatible copy")
	}
	grant := PhoneCopy{ID: row.ID, Release: row.ReleaseID, Generation: row.Generation, Revision: row.Revision}
	if service.PhoneCopyValid(grant) {
		t.Error("desktop-only release accepted for a phone grant")
	}
	if page, err := service.PhonePage(t.Context(), grant, false, PhoneModels{}); !errors.Is(err, persistence.ErrAppGeneration) || page != nil {
		t.Errorf("phone received a desktop-only package or unexpected error: %v", err)
	}
	if _, err := service.PhoneRPC(t.Context(), grant, []byte(`{"method":"sql.dataVersion"}`)); !errors.Is(err, persistence.ErrAppGeneration) {
		t.Errorf("phone RPC did not reject a desktop-only grant: %v", err)
	}
}

func TestPhoneCameraNeedsAnInstalledGrantButNoModel(t *testing.T) {
	service, copies := phoneFixture(t, "Notes")
	if copies[0].CanCapture || copies[0].CanExport {
		t.Fatal("undeclared camera or export offered")
	}
	pkg, err := FromFiles(map[string][]byte{
		"manifest.json": []byte(`{"format":"cove.browser-app/1","publisher":"personal","app":"photos","name":"Photos","version":"1.0.0","entry":"index.html","capabilities":["camera.capture","files.save"]}`),
		"index.html":    []byte("<title>Photos</title>"),
	})
	if err != nil {
		t.Fatal(err)
	}
	preview, err := service.Preview("owner", pkg)
	if err != nil {
		t.Fatal(err)
	}
	app, err := service.Install(t.Context(), "owner", preview.ID, "", "Photos", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	current := func() PhoneCopy {
		t.Helper()
		for _, copy := range service.PhoneCopies() {
			if copy.ID == app.ID {
				return copy
			}
		}
		t.Fatal("missing camera copy")
		return PhoneCopy{}
	}
	if current().CanCapture || current().CanExport {
		t.Fatal("manifest alone enabled the camera or exports")
	}
	app, err = service.Configure(app.ID, app.Revision, app.Name, true, []string{"camera.capture"}, false, "", "", nil)
	if err != nil {
		t.Fatal(err)
	}
	c := current()
	if !c.CanCapture || c.CanExport || c.Edit {
		t.Fatal("wrong camera or edit eligibility")
	}
	app, err = service.Configure(app.ID, app.Revision, app.Name, true, []string{"files.save"}, false, "", "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if service.PhoneCopyValid(c) || current().CanCapture || !current().CanExport {
		t.Fatal("camera and local file export grants must be independent")
	}
	c = current()
	for _, method := range []string{"audio.open", "audio.save", "camera.capture", "media.export", "files.open", "files.save"} {
		if _, err := service.PhoneRPC(t.Context(), c, []byte(`{"method":"`+method+`"}`)); err == nil {
			t.Fatal("phone grant exposed Mac tool", method)
		}
	}
	if _, err := service.Configure(app.ID, app.Revision, app.Name, true, nil, false, "", "", nil); err != nil {
		t.Fatal(err)
	}
	if service.PhoneCopyValid(c) || current().CanExport {
		t.Fatal("revoked file export grant survived")
	}
}

func TestPhoneSchemaRequiresMacInitializationAndExactHistory(t *testing.T) {
	service, copies := phoneFixture(t, "Notes")
	c := copies[0]
	ctx := t.Context()
	if _, err := service.PhoneRPC(ctx, c, []byte(phoneTestMigration)); !errors.Is(err, ErrPhoneSchema) {
		t.Fatalf("uninitialized copy accepted migration, got %v", err)
	}
	openPhoneFixtureOnMac(t, service, c)
	for _, raw := range []string{
		`{"method":"sql.migrate","steps":[[{"sql":"CREATE TABLE other(body TEXT)"}]]}`,
		`{"method":"sql.migrate","steps":[[{"sql":"CREATE TABLE notes(body TEXT)"}],[{"sql":"CREATE TABLE other(body TEXT)"}]]}`,
	} {
		if _, err := service.PhoneRPC(ctx, c, []byte(raw)); !errors.Is(err, ErrPhoneSchema) {
			t.Fatalf("different migration history accepted, got %v", err)
		}
	}
	if version, err := service.PhoneRPC(ctx, c, []byte(phoneTestMigration)); err != nil || version != 1 {
		t.Fatalf("the original schema should still match, got %v, %v", version, err)
	}
}

func TestPhoneEditsPersistOnMacAndStayInSelectedCopy(t *testing.T) {
	service, copies := phoneFixture(t, "Notes", "Notes")
	first, second := copies[0], copies[1]
	if first.ID == second.ID || first.Name == second.Name {
		t.Fatal("identically named copies need distinguishable choices")
	}
	for _, c := range copies {
		openPhoneFixtureOnMac(t, service, c)
	}
	ctx := t.Context()
	insert := `{"method":"sql.execute","statement":{"sql":"INSERT INTO notes VALUES(?)","params":["draft"]}}`
	if _, err := service.PhoneRPC(ctx, first, []byte(insert)); err == nil {
		t.Fatal("read-only granted a write")
	}
	first.Edit = true
	if _, err := service.PhoneRPC(ctx, first, []byte(insert)); err != nil {
		t.Fatal(err)
	}
	for _, stmt := range []string{"DELETE FROM notes", "INSERT OR REPLACE INTO notes VALUES('other')"} {
		if _, err := service.PhoneRPC(ctx, first, []byte(`{"method":"sql.execute","statement":{"sql":"`+stmt+`"}}`)); err == nil {
			t.Fatal("edit granted removal")
		}
	}
	transaction := `{"method":"sql.transaction","statements":[{"sql":"UPDATE notes SET body=?","params":["saved"]}]}`
	if _, err := service.PhoneRPC(ctx, first, []byte(transaction)); err != nil {
		t.Fatal(err)
	}
	for _, c := range copies {
		const query = `{"method":"sql.query","statement":{"sql":"SELECT body FROM notes"}}`
		phone, err := service.PhoneRPC(ctx, c, []byte(query))
		if err != nil {
			t.Fatal(err)
		}
		mac, err := service.RPC(ctx, "owner", c.ID, Request{
			Generation: c.Generation, Method: "sql.query", Statement: persistence.AppSQLStatement{SQL: "SELECT body FROM notes"},
		})
		if err != nil {
			t.Fatal(err)
		}
		for _, result := range []any{phone, mac} {
			rows := result.(persistence.AppSQLResult).Rows
			if c.ID == first.ID && (len(rows) != 1 || rows[0]["body"] != "saved") {
				t.Fatal("saved phone edit missing")
			}
			if c.ID == second.ID && len(rows) != 0 {
				t.Fatal("phone edit crossed the copy boundary")
			}
		}
	}
}

func TestPhoneRejectsMalformedAndDesktopRequests(t *testing.T) {
	service, copies := phoneFixture(t, "Notes")
	c := copies[0]
	openPhoneFixtureOnMac(t, service, c)
	for _, raw := range []string{
		`{"method":`,
		`{"method":"ai.generate"}`,
		`{"method":"chat.attach"}`,
		`{"method":"camera.capture"}`,
		`{"method":"sql.query","statement":{"sql":"SELECT 1"},"instance":"other"}`,
		`{"method":"sql.query","statement":{"sql":"SELECT 1","extra":true}}`,
		`{"method":"sql.query","statement":{"sql":"SELECT 1"}} {}`,
		`{"method":"sql.execute","statement":{"sql":"DELETE FROM notes"},"steps":[]}`,
		`{"method":"sql.transaction","statement":{"sql":"DELETE FROM notes"},"statements":[]}`,
		`{"method":"sql.migrate"}`,
	} {
		if _, err := service.PhoneRPC(t.Context(), c, []byte(raw)); err == nil {
			t.Fatalf("accepted invalid phone request %s", raw)
		}
	}
}

func TestPhoneRevokesChangedOrDisabledCopy(t *testing.T) {
	service, copies := phoneFixture(t, "Notes")
	c := copies[0]
	openPhoneFixtureOnMac(t, service, c)
	rejected := func(stale PhoneCopy) {
		t.Helper()
		if service.PhoneCopyValid(stale) {
			t.Fatal("copy is still eligible")
		}
		if _, err := service.PhonePage(t.Context(), stale, false, PhoneModels{}); !errors.Is(err, persistence.ErrAppGeneration) {
			t.Fatalf("bundle did not reject stale grant, got %v", err)
		}
		const edit = `{"method":"sql.execute","statement":{"sql":"INSERT INTO notes VALUES('stale')"}}`
		if _, err := service.PhoneRPC(t.Context(), stale, []byte(edit)); !errors.Is(err, persistence.ErrAppGeneration) {
			t.Fatalf("edit did not reject stale grant, got %v", err)
		}
	}
	updated, err := service.Configure(c.ID, c.Revision, "Work", true, nil, false, "", "", nil)
	if err != nil {
		t.Fatal(err)
	}
	rejected(c)
	c.Revision = updated.Revision
	if !service.PhoneCopyValid(c) {
		t.Fatal("updated enabled copy should be available for a new pairing")
	}
	disabled, err := service.Configure(c.ID, c.Revision, "Work", false, nil, false, "", "", nil)
	if err != nil {
		t.Fatal(err)
	}
	c.Revision = disabled.Revision
	rejected(c)
	if len(service.PhoneCopies()) != 0 {
		t.Fatal("disabled copy offered for approval")
	}
}

func TestPhonePendingUpgradeRequiresMacStartup(t *testing.T) {
	service, copies := phoneFixture(t, "Notes")
	old := copies[0]
	openPhoneFixtureOnMac(t, service, old)
	preview, err := service.Preview("owner", fixturePackage(t, "2.0.0"))
	if err != nil {
		t.Fatal(err)
	}
	row, err := service.Install(t.Context(), "owner", preview.ID, old.ID, "Notes", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	updated := PhoneCopy{ID: row.ID, Name: row.Name, Release: row.ReleaseID, Generation: row.Generation, Revision: row.Revision}
	if service.PhoneCopyValid(updated) || len(service.PhoneCopies()) != 0 {
		t.Fatal("pending upgrade was available to a phone")
	}
	openPhoneFixtureOnMac(t, service, updated)
	ready := service.PhoneCopies()
	if len(ready) != 1 || ready[0].Release != row.ReleaseID || service.PhoneCopyValid(old) {
		t.Fatal("only the updated copy should be eligible after Mac startup")
	}
}

func TestPhonePageDefersOnlyPackagedAudio(t *testing.T) {
	s, copies := phoneFixture(t, "Notes")
	page, err := s.PhonePage(t.Context(), copies[0], true, PhoneModels{})
	if err != nil {
		t.Fatal(err)
	}
	r, err := gzip.NewReader(bytes.NewReader(page.Bundle))
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	var bundle phoneBundle
	if err = json.NewDecoder(r).Decode(&bundle); err != nil {
		t.Fatal(err)
	}
	const name = "music/track.mp3"
	if len(bundle.Files) != 2 || len(bundle.Media) != 1 || bundle.Media[0] != name || len(page.Media) != 1 ||
		bundle.Files[name] != nil || len(page.Media[name]) != 200000 {
		t.Fatal("incorrect page resources")
	}
}

// The desktop installation can opt into a packaged initial schema.
// Remote startup must still verify the exact history, including after updates.
func TestPreparedPhoneCopy(t *testing.T) {
	s, _ := phoneFixture(t)
	install := func(version, target, schema string) (Installed, error) {
		pkg, err := FromFiles(map[string][]byte{
			"manifest.json":     []byte(`{"format":"cove.browser-app/1","publisher":"personal","app":"notes","name":"Notes","version":"` + version + `","entry":"index.html"}`),
			"index.html":        []byte("<title>Notes</title>"),
			"cove-startup.json": []byte(schema),
		})
		if err != nil {
			t.Fatal(err)
		}
		preview, err := s.Preview("owner", pkg)
		if err != nil {
			t.Fatal(err)
		}
		return s.Install(t.Context(), "owner", preview.ID, target, "Notes", nil, nil)
	}
	const schema = `{"format":"cove.startup/1","steps":[[{"sql":"CREATE TABLE notes(body TEXT)"}]]}`
	if _, err := install("1.0.0", "", `{"format":"cove.startup/1","steps":[[{"sql":"invalid query"}]]}`); err == nil || len(s.PhoneCopies()) != 0 {
		t.Fatal("failed initialization exposed copy")
	}
	row, err := install("1.1.0", "", schema)
	if err != nil {
		t.Fatal(err)
	}
	copy := s.PhoneCopies()[0]
	copy.Edit = true
	if _, err = s.PhoneRPC(t.Context(), copy, []byte(phoneTestMigration)); err != nil {
		t.Fatal(err)
	}
	if _, err = s.PhoneRPC(t.Context(), copy, []byte(`{"method":"sql.migrate","steps":[[{"sql":"CREATE TABLE unexpected(body TEXT)"}]]}`)); !errors.Is(err, ErrPhoneSchema) {
		t.Fatal("unexpected history", err)
	}
	if _, err = s.PhoneRPC(t.Context(), copy, []byte(`{"method":"sql.execute","statement":{"sql":"INSERT INTO notes(body) VALUES ('saved')"}}`)); err != nil {
		t.Fatal(err)
	}
	row, err = install("1.2.0", row.ID, schema)
	if err != nil || row.PendingUpgrade || len(s.PhoneCopies()) != 1 {
		t.Fatal("unchanged migration unavailable", err)
	}
	copy = s.PhoneCopies()[0]
	data, err := s.PhoneRPC(t.Context(), copy, []byte(`{"method":"sql.query","statement":{"sql":"SELECT body FROM notes"}}`))
	raw, _ := json.Marshal(data)
	if err != nil || !bytes.Contains(raw, []byte("saved")) {
		t.Fatal("upgrade lost existing data", err)
	}
	row, err = install("1.3.0", row.ID, `{"format":"cove.startup/1","steps":[[{"sql":"CREATE TABLE notes(body TEXT)"}],[{"sql":"CREATE TABLE later(body TEXT)"}]]}`)
	if err != nil || !row.PendingUpgrade || len(s.PhoneCopies()) != 0 {
		t.Fatal("update bypassed desktop migration", err)
	}
	db, err := s.Store.Database(row.ID, row.Generation, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.VerifyPhoneSchema(t.Context(), row.Generation, [][]persistence.AppSQLStatement{{{SQL: "CREATE TABLE notes(body TEXT)"}}}); err != nil {
		t.Fatal("migration applied on update", err)
	}
}

func TestPhonePhotoStoreHonorsChannelsAndEdit(t *testing.T) {
	service, copies := phoneFixture(t, "Photos")
	copy := copies[0]
	openPhoneFixtureOnMac(t, service, copy)
	const chunk = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
	const put = `{"method":"media.put","media":{"mime":"image/png","chunk":"` + chunk + `","final":true}}`
	phone := func(body string) (any, error) {
		return service.PhoneRPC(t.Context(), copy, []byte(body))
	}
	copy.Edit = true
	if _, err := phone(put); err == nil {
		t.Fatal("accepted media without a phone view")
	}
	copy.PhotoSession = "view"
	copy.Edit = false
	if _, err := phone(put); err == nil {
		t.Fatal("accepted media without edit")
	}
	copy.Edit = true
	result, err := phone(put)
	if err != nil {
		t.Fatal(err)
	}
	id := result.(persistence.AppMediaResult).ID
	copy.Edit = false
	copy.Delete = true
	for _, body := range []string{
		`{"method":"media.remove","media":{"id":"` + id + `"}}`,
		`{"method":"media.usage","statement":{"sql":"SELECT 1"}}`,
		`{"method":"sql.query","media":{"id":"` + id + `"},"statement":{"sql":"SELECT 1"}}`,
	} {
		if _, err := phone(body); err == nil {
			t.Fatal("phone accepted invalid request", body)
		}
	}
	req := `{"method":"media.get","media":{"id":"` + id + `"}}`
	if got, err := phone(req); err != nil || got.(persistence.AppMediaRequest).Chunk != chunk {
		t.Fatal("paired view lost access", err)
	}
	mac := Request{Method: "media.get", Generation: copy.Generation, Media: &persistence.AppMediaRequest{ID: id}}
	if got, err := service.RPC(t.Context(), "owner", copy.ID, mac); err != nil || got.(persistence.AppMediaRequest).Chunk != chunk {
		t.Fatal("Mac could not read photo", err)
	}
	copy.Generation++
	if _, err := phone(req); err == nil {
		t.Fatal("stale phone copy could read the photo")
	}
}
