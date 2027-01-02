package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func extensionAppTest(t *testing.T) (*appruntime.Service, func(string, string, string, string, int) []byte, func() []extensionAppItem) {
	t.Helper()
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	runtime := appruntime.New(store, nil, nil, nil)
	server := NewServer(Config{BrowserApps: runtime})
	code, err := server.extensionAccess.IssueCode()
	if err != nil {
		t.Fatal(err)
	}
	token, err := server.extensionAccess.Redeem(code, func() (string, error) { return "chrome", nil })
	if err != nil {
		t.Fatal(err)
	}
	handler := server.extensionHandler()
	call := func(method, path, view, body string, want int) []byte {
		t.Helper()
		req := httptest.NewRequest(method, extensionPrefix+path, strings.NewReader(body))
		req.Header.Set("Origin", extensionOrigin)
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set(extensionAppHeader, view)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s returned %d, want %d", method, path, w.Code, want)
		}
		return w.Body.Bytes()
	}
	catalog := func() []extensionAppItem {
		t.Helper()
		var result struct {
			SupportsBrowserClippings bool               `json:"supportsBrowserClippings"`
			SupportedInputTypes      []string           `json:"supportedInputTypes"`
			Apps                     []extensionAppItem `json:"apps"`
		}
		if err := json.Unmarshal(call("GET", "apps", "", "", http.StatusOK), &result); err != nil {
			t.Fatal(err)
		}
		if !result.SupportsBrowserClippings {
			t.Fatal("Host clipping support must be discoverable independently of installed copies")
		}
		if !slices.Contains(result.SupportedInputTypes, appruntime.BrowserSelection) {
			t.Fatal("Host selection support must be discoverable independently of installed copies")
		}
		if !slices.Contains(result.SupportedInputTypes, appruntime.BrowserTabs) {
			t.Fatal("Host tab support must be discoverable independently of installed copies")
		}
		return result.Apps
	}
	return runtime, call, catalog
}

func TestChromeBrowserTableInputs(t *testing.T) {
	for _, tc := range []struct {
		name, optional    string
		required, enabled bool
	}{
		{"selection only", "", false, false},
		{"unknown", `["cove.browser-table/2","files.open"]`, false, false},
		{"invalid", `["cove.browser-table/1",null]`, false, false},
		{"optional", `["cove.browser-table/1","future.input/1"]`, false, true},
		{"required", "", true, true},
		{"both", `["cove.browser-table/1"]`, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rt, call, catalog := extensionAppTest(t)
			base := appruntime.InputDeclarations{{Type: appruntime.BrowserSelection}}
			want := append(slices.Clone(base), appruntime.InputDeclaration{Type: appruntime.BrowserTable})
			if tc.required {
				base = want
			}
			if !tc.enabled {
				want = base
			}
			manifest, err := json.Marshal(appruntime.Manifest{
				Publisher: "example", App: "receiver", Name: "Receiver", Format: appruntime.Format,
				Version: "1.0.0", Entry: "index.html", Accepts: base,
			})
			if err != nil {
				t.Fatal(err)
			}
			files := map[string][]byte{"manifest.json": manifest, "index.html": []byte("<title>Receiver</title>")}
			if tc.optional != "" {
				files["cove-optional-inputs.json"] = []byte(tc.optional)
			}
			pkg, err := appruntime.FromFiles(files)
			if err != nil {
				t.Fatal(err)
			}
			preview, err := rt.Preview("owner", pkg)
			if err != nil {
				t.Fatal(err)
			}
			app, err := rt.Install(t.Context(), "owner", preview.ID, "", "Receiver", nil, nil)
			if err != nil {
				t.Fatal(err)
			}
			if !slices.Equal(app.Manifest.Accepts, base) || len(app.Grants) != 0 {
				t.Fatal("optional inputs changed the base manifest or installed permissions")
			}
			items := catalog()
			if len(items) != 1 || !slices.Equal(items[0].Accepts, want) {
				t.Fatal("unexpected catalog inputs")
			}
			var opened struct {
				View    string
				Accepts appruntime.InputDeclarations
			}
			prefix := "apps/" + app.ID + "/"
			if err := json.Unmarshal(call("POST", prefix+"open", "", "", http.StatusCreated), &opened); err != nil || !slices.Equal(opened.Accepts, want) {
				t.Fatal("opened inputs must agree with the catalog")
			}
			status := http.StatusForbidden
			if tc.enabled {
				status = http.StatusOK
			}
			call("POST", prefix+"browser-session", "", "", http.StatusForbidden)
			call("POST", prefix+"browser-session", opened.View, "", status)
			call("POST", prefix+"tab-session", opened.View, "", http.StatusForbidden)
			if _, err := rt.Configure(app.ID, app.Revision, app.Name, false, nil, false, "", "", nil); err != nil {
				t.Fatal(err)
			}
			call("POST", prefix+"browser-session", opened.View, "", http.StatusConflict)
		})
	}
}

func TestChromeTabSession(t *testing.T) {
	rt, call, catalog := extensionAppTest(t)
	pkg, err := appruntime.FromFiles(map[string][]byte{
		"manifest.json": []byte(`{
			"format":"cove.browser-app/1","publisher":"example","app":"tabs",
			"name":"Tabs","version":"1.0.0","entry":"index.html"
		}`),
		"index.html":                []byte("<title>Tabs</title>"),
		"cove-optional-inputs.json": []byte(`["cove.browser-tabs/1"]`),
	})
	if err != nil {
		t.Fatal(err)
	}
	preview, err := rt.Preview("owner", pkg)
	if err != nil {
		t.Fatal(err)
	}
	app, err := rt.Install(t.Context(), "owner", preview.ID, "", "My tabs", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	release, err := rt.Store.Release(app.ReleaseID)
	if err != nil || strings.Contains(string(release.Manifest), appruntime.BrowserTabs) || len(app.Manifest.Accepts) != 0 || len(app.Grants) != 0 {
		t.Fatal("optional tab support must not change the stored manifest or grants")
	}
	items := catalog()
	want := []appruntime.InputDeclaration{{Type: appruntime.BrowserTabs}}
	if len(items) != 1 || !slices.Equal(items[0].Accepts, want) {
		t.Fatal("missing tab input in catalog")
	}
	prefix := "apps/" + app.ID + "/"
	open := func() string {
		t.Helper()
		var opened struct {
			View    string
			Accepts []appruntime.InputDeclaration
		}
		if err := json.Unmarshal(call("POST", prefix+"open", "", "", http.StatusCreated), &opened); err != nil || !slices.Equal(opened.Accepts, want) {
			t.Fatal("opened tab input must match the catalog")
		}
		return opened.View
	}
	view := open()
	path := prefix + "tab-session"
	call("POST", path, "", "", http.StatusForbidden)
	call("POST", "apps/other/tab-session", view, "", http.StatusForbidden)
	call("POST", path, view, `{"tabs":[]}`, http.StatusBadRequest)
	call("POST", path+"?tabs=1", view, "", http.StatusBadRequest)
	call("POST", prefix+"browser-session", view, "", http.StatusForbidden)
	for range 2 {
		if strings.TrimSpace(string(call("POST", path, view, "", http.StatusOK))) != `{"ok":true}` {
			t.Fatal("expected only a session acknowledgement")
		}
	}
	call("DELETE", prefix+"view", view, "", http.StatusNoContent)
	call("POST", path, view, "", http.StatusForbidden)
	view = open()
	app, err = rt.Configure(app.ID, app.Revision, "Other name", true, nil, false, "", "", nil)
	if err != nil {
		t.Fatal(err)
	}
	call("POST", path, view, "", http.StatusConflict)
	view = open()
	if _, err := rt.Configure(app.ID, app.Revision, app.Name, false, nil, false, "", "", nil); err != nil {
		t.Fatal(err)
	}
	call("POST", path, view, "", http.StatusConflict)
	call("DELETE", "connection", "", "", http.StatusNoContent)
	call("POST", path, view, "", http.StatusUnauthorized)
}

func TestChromeTabSessionIsolation(t *testing.T) {
	rt, call, catalog := extensionAppTest(t)
	type panel struct {
		prefix, view string
	}
	open := func(publisher string, tabs bool) panel {
		t.Helper()
		files := map[string][]byte{
			"manifest.json": []byte(`{
				"format":"cove.browser-app/1","publisher":"` + publisher + `","app":"workspace",
				"name":"Workspace","version":"1.0.0","entry":"index.html",
				"accepts":[{"type":"cove.browser-selection/1"}]
			}`),
			"index.html": []byte("<title>Workspace</title>"),
		}
		want := []appruntime.InputDeclaration{{Type: appruntime.BrowserSelection}}
		if tabs {
			files["cove-optional-inputs.json"] = []byte(`["cove.browser-table/1","cove.browser-tabs/1"]`)
			want = append(want, appruntime.InputDeclaration{Type: appruntime.BrowserTable}, appruntime.InputDeclaration{Type: appruntime.BrowserTabs})
		}
		pkg, err := appruntime.FromFiles(files)
		if err != nil {
			t.Fatal(err)
		}
		preview, err := rt.Preview("owner", pkg)
		if err != nil {
			t.Fatal(err)
		}
		app, err := rt.Install(t.Context(), "owner", preview.ID, "", publisher, nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		if len(app.Manifest.Accepts) != 1 || len(app.Grants) != 0 {
			t.Fatal("unexpected persistent inputs or grants")
		}
		prefix := "apps/" + app.ID + "/"
		var opened struct {
			View    string
			Accepts []appruntime.InputDeclaration
		}
		if err := json.Unmarshal(call("POST", prefix+"open", "", "", http.StatusCreated), &opened); err != nil || !slices.Equal(opened.Accepts, want) {
			t.Fatal("the panel must offer only its own inputs")
		}
		return panel{prefix, opened.View}
	}
	first, second, textOnly := open("first", true), open("second", true), open("third", false)
	if len(catalog()) != 3 {
		t.Fatal("expected three installed copies")
	}
	for _, p := range []panel{first, second} {
		call("POST", p.prefix+"tab-session", p.view, "", http.StatusOK)
		call("POST", p.prefix+"browser-session", p.view, "", http.StatusOK)
	}
	call("POST", second.prefix+"tab-session", first.view, "", http.StatusForbidden)
	call("POST", first.prefix+"tab-session", second.view, "", http.StatusForbidden)
	call("POST", textOnly.prefix+"tab-session", textOnly.view, "", http.StatusForbidden)
	call("DELETE", first.prefix+"view", first.view, "", http.StatusNoContent)
	call("POST", second.prefix+"tab-session", second.view, "", http.StatusOK)
}

func TestChromeReadingInboxClippings(t *testing.T) {
	runtime, call, catalog := extensionAppTest(t)
	if len(catalog()) != 0 {
		t.Fatal("Expected an empty catalog before installation")
	}
	pkg, err := appruntime.FromFiles(map[string][]byte{
		"manifest.json": []byte(`{
			"format":"cove.browser-app/1","publisher":"bookshelf","app":"reading-inbox",
			"name":"Reading Inbox","version":"3.2.1","entry":"index.html",
			"accepts":[{"type":"cove.browser-selection/1"}],
			"views":{"panel":"index.html","suggestFor":["Save a research excerpt"]},
			"actions":[{"name":"inbox.browserClippings","description":"Manage highlights",
				"inputSchema":{"type":"object","required":["operation"],
				"properties":{"operation":{"type":"string","enum":["list"]}}}}]
		}`),
		"index.html": []byte("<title>Reading Inbox</title>"),
	})
	if err != nil {
		t.Fatal(err)
	}
	preview, err := runtime.Preview("owner", pkg)
	if err != nil {
		t.Fatal(err)
	}
	app, err := runtime.Install(t.Context(), "owner", preview.ID, "", "My shelf", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	items := catalog()
	if len(items) != 1 || items[0].ID != app.ID || !items[0].BrowserClippings {
		t.Fatal("An enabled, renamed Reading Inbox 3.2.1 copy must advertise its declared action")
	}
	wantInputs := appruntime.InputDeclarations{{Type: appruntime.BrowserSelection}}
	if !slices.Equal(items[0].SuggestFor, []string{"Save a research excerpt"}) {
		t.Fatal("The selection chooser needs the installed release's example requests")
	}
	if items[0].ReleaseID != app.ReleaseID || !slices.Equal(items[0].Accepts, wantInputs) {
		t.Fatal("The catalog must also report the installed release and its selection input")
	}
	prefix := "apps/" + app.ID + "/"
	var opened struct {
		View      string
		ReleaseID string `json:"releaseId"`
		Accepts   appruntime.InputDeclarations
	}
	if err := json.Unmarshal(call("POST", prefix+"open", "", "", http.StatusCreated), &opened); err != nil {
		t.Fatal(err)
	}
	if opened.ReleaseID != items[0].ReleaseID || !slices.Equal(opened.Accepts, items[0].Accepts) {
		t.Fatal("Opening the same release must return the advertised selection input")
	}
	call("POST", prefix+"browser-session", "", "", http.StatusForbidden)
	call("POST", prefix+"browser-session", opened.View, "", http.StatusForbidden)
	action := prefix + "actions/inbox.browserClippings"
	input := `{"input":{"operation":"list"}}`
	call("POST", action, "", input, http.StatusForbidden)
	call("POST", action, opened.View, input, http.StatusOK)
	call("POST", action, opened.View, `{"input":{"operation":"unknown"}}`, http.StatusBadRequest)
	call("POST", action, opened.View, `{"result":{"text":"{}"}}`, http.StatusOK)
	call("POST", action, opened.View, `{"result":{"unexpected":true}}`, http.StatusBadRequest)
	call("POST", prefix+"actions/inbox.shelf", opened.View, input, http.StatusNotFound)
	if _, err := runtime.Configure(app.ID, app.Revision, app.Name, false, nil, false, "", "", nil); err != nil {
		t.Fatal(err)
	}
	if len(catalog()) != 0 {
		t.Fatal("Disabled copies must leave the catalog")
	}
	call("POST", action, opened.View, input, http.StatusConflict)
	call("POST", prefix+"browser-session", opened.View, "", http.StatusConflict)
}

func clippingProjectTest(t *testing.T) (*chat.Service, persistence.Project, func(string, string, map[string]any, int) []byte) {
	t.Helper()
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	service := chat.NewService(store, nil, nil)
	privacy, err := chat.OpenPrivacy(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	server := NewServer(Config{Store: store, Chat: service, Privacy: privacy})
	project, err := service.SaveProject(t.Context(), "", persistence.ProjectInput{Name: "Highlights", Instructions: "Private project instructions"})
	if err != nil {
		t.Fatal(err)
	}
	code, err := server.extensionAccess.IssueCode()
	if err != nil {
		t.Fatal(err)
	}
	token, err := server.extensionAccess.Redeem(code, func() (string, error) { return "chrome", nil })
	if err != nil {
		t.Fatal(err)
	}
	handler := server.extensionHandler()
	call := func(method, path string, input map[string]any, want int) []byte {
		t.Helper()
		body, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, extensionPrefix+"clippings/projects"+path, strings.NewReader(string(body)))
		req.Header.Set("Origin", extensionOrigin)
		req.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s projects returned %d, want %d: %s", method, w.Code, want, w.Body)
		}
		return w.Body.Bytes()
	}
	return service, project, call
}

func TestChromeClippingProjectPrivacyReview(t *testing.T) {
	for _, local := range []bool{false, true} {
		service, project, call := clippingProjectTest(t)
		if err := service.SetProjectLocal(t.Context(), project.ID, local); err != nil {
			t.Fatal(err)
		}
		var choices []map[string]any
		if err := json.Unmarshal(call("GET", "", nil, http.StatusOK), &choices); err != nil {
			t.Fatal(err)
		}
		if len(choices) != 1 || len(choices[0]) != 4 || choices[0]["id"] != project.ID ||
			choices[0]["name"] != project.Name || choices[0]["revision"] != float64(project.Revision) ||
			choices[0]["local_only"] != local {
			t.Fatal("Project picker should expose only ID, name, revision and current privacy policy")
		}
		if err := service.SetProjectLocal(t.Context(), project.ID, !local); err != nil {
			t.Fatal(err)
		}
		const markdown = "Reviewed excerpt"
		input := map[string]any{"revision": project.Revision, "markdown": markdown, "local_only": local}
		body := call("POST", "/"+project.ID, input, http.StatusConflict)
		if !strings.Contains(string(body), "project_context_changed") {
			t.Fatal("Stale policy should require a new project review")
		}
		input["local_only"] = !local
		call("POST", "/"+project.ID, input, http.StatusNoContent)
		call("POST", "/"+project.ID, input, http.StatusConflict)
		got, err := service.GetProject(t.Context(), project.ID)
		if err != nil {
			t.Fatal(err)
		}
		if got.LocalOnly != !local || len(got.Sources) != 1 || len(got.Sources[0].Snapshot.Sections) != 1 || got.Sources[0].Snapshot.Sections[0].Text != markdown {
			t.Fatal("Expected only the reviewed source to be saved under the current privacy policy")
		}
	}
}

func TestChromeClippingProjectSourceUsesProjectLimits(t *testing.T) {
	service, project, call := clippingProjectTest(t)
	add := func(revision int64, markdown string, want int) {
		t.Helper()
		call("POST", "/"+project.ID, map[string]any{"revision": revision, "markdown": markdown}, want)
	}

	// A valid source can exceed the old character and encoded body limits.
	markdown := strings.Repeat("\U0001f642", documents.MaxTextCharacters-1)
	add(project.Revision, markdown+"x", http.StatusNoContent)
	add(project.Revision, "A stale addition", http.StatusConflict)
	add(project.Revision+1, "Over the combined source limit", http.StatusBadRequest)
	add(project.Revision+1, markdown+"xx", http.StatusBadRequest)
	got, err := service.GetProject(t.Context(), project.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Sources) != 1 || got.Sources[0].Snapshot.Characters != documents.MaxTextCharacters {
		t.Fatalf("Expected one source containing %d characters", documents.MaxTextCharacters)
	}
}

func TestChromeExtensionAccess(t *testing.T) {
	t.Run("unpacked", func(t *testing.T) {
		testChromeExtensionAccess(t, extensionOrigin)
	})
	t.Run("web store", func(t *testing.T) {
		testChromeExtensionAccess(t, storeExtensionOrigin)
	})
}

func testChromeExtensionAccess(t *testing.T, extensionOrigin string) {
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	service := &extensionChatFixture{Chat: chat.NewService(store, nil, nil)}
	server := NewServer(Config{LaunchToken: "launch-token", Store: store, Chat: service, Features: &Features{ModelCatalog: service, BrowserTools: service}})
	browserToken, csrf := launchBrowserSession(t, server)
	handler := server.Handler()

	serve := func(request *http.Request, want int) *httptest.ResponseRecorder {
		t.Helper()
		addr := &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 47123}
		request = request.WithContext(context.WithValue(request.Context(), http.LocalAddrContextKey, addr))
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != want {
			t.Fatalf("%s %s returned %d, want %d: %s", request.Method, request.URL.Path, response.Code, want, response.Body)
		}
		return response
	}
	call := func(method, path, origin, token, proof, body string, want int) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(method, "http://127.0.0.1:47123"+path, strings.NewReader(body))
		if origin != "" {
			request.Header.Set("Origin", origin)
		}
		if strings.HasPrefix(path, extensionPrefix) {
			request.Header.Set("Authorization", "Bearer "+token)
		} else {
			request.Header.Set("X-Cove-Session-Token", token)
			request.Header.Set("X-Cove-CSRF-Token", proof)
		}
		return serve(request, want)
	}

	browserOrigin := "http://127.0.0.1:47123"
	pairingRoute := "/api/chrome-extension"
	call("POST", pairingRoute, browserOrigin, browserToken, "", "", http.StatusForbidden)
	wrongPort := httptest.NewRequest("POST", "http://127.0.0.1:47124"+pairingRoute, nil)
	wrongPort.Header.Set("Origin", "http://127.0.0.1:47124")
	wrongPort.Header.Set("X-Cove-Session-Token", browserToken)
	wrongPort.Header.Set("X-Cove-CSRF-Token", csrf)
	serve(wrongPort, http.StatusBadRequest)
	codeResponse := call("POST", pairingRoute, browserOrigin, browserToken, csrf, "", http.StatusCreated)
	var code struct{ Code string }
	if err := json.Unmarshal(codeResponse.Body.Bytes(), &code); err != nil {
		t.Fatal(err)
	}
	port, value, ok := strings.Cut(code.Code, ".")
	if !ok || port != "47123" || len(value) != 43 {
		t.Fatal("The pairing code should include the bound port")
	}
	payload := `{"code":"` + value + `"}`
	call("POST", extensionPrefix+"pair", "https://example.invalid", "", "", payload, http.StatusForbidden)
	call("POST", extensionPrefix+"pair", "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "", "", payload, http.StatusForbidden)
	call("POST", extensionPrefix+"pair", "", "", "", payload, http.StatusForbidden)
	paired := call("POST", extensionPrefix+"pair", extensionOrigin, "", "", payload, http.StatusCreated)
	var grant struct{ Token string }
	if err := json.Unmarshal(paired.Body.Bytes(), &grant); err != nil {
		t.Fatal(err)
	}
	call("POST", extensionPrefix+"pair", extensionOrigin, "", "", payload, http.StatusUnauthorized)
	call("GET", extensionPrefix+"status", extensionOrigin, browserToken, "", "", http.StatusUnauthorized)
	call("GET", extensionPrefix+"apps", extensionOrigin, browserToken, "", "", http.StatusUnauthorized)
	call("POST", extensionPrefix+"apps/copy/actions/inbox.browserClippings", extensionOrigin, browserToken, "", `{}`, http.StatusUnauthorized)
	call("POST", extensionPrefix+"clippings/pdf", extensionOrigin, browserToken, "", `{}`, http.StatusUnauthorized)
	call("GET", extensionPrefix+"clippings/projects", extensionOrigin, browserToken, "", "", http.StatusUnauthorized)
	call("POST", extensionPrefix+"clippings/projects/project", extensionOrigin, browserToken, "", `{}`, http.StatusUnauthorized)
	call("POST", extensionPrefix+"clippings/pdf", extensionOrigin, grant.Token, "", `{"name":"source.md","data":"dGVzdA=="}`, http.StatusBadRequest)
	call("GET", extensionPrefix+"status", "", grant.Token, "", "", http.StatusForbidden)
	call("GET", extensionPrefix+"status", "https://example.invalid", grant.Token, "", "", http.StatusForbidden)
	read := httptest.NewRequest("GET", browserOrigin+extensionPrefix+"status", nil)
	read.Header.Set("Authorization", "Bearer "+grant.Token)
	read.Header.Set("Sec-Fetch-Mode", "cors")
	read.Header.Set("Sec-Fetch-Dest", "empty")
	read.Header.Set("Sec-Fetch-Site", "same-origin")
	serve(read, http.StatusForbidden)
	read.Header.Set("Sec-Fetch-Site", "none")
	serve(read, http.StatusOK)
	call("GET", extensionPrefix+"apps", extensionOrigin, grant.Token, "", "", http.StatusServiceUnavailable)
	call("GET", "/api/conversations", "", grant.Token, "", "", http.StatusUnauthorized)

	ctx := context.Background()
	input := `{"client_request_id":"2a104aaa-0d50-42dc-893f-17ec65951870","body":"Summarize this.","web_search_enabled":true}`
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", input, http.StatusConflict)
	options := call("GET", extensionPrefix+"status", extensionOrigin, grant.Token, "", "", http.StatusOK)
	if strings.Contains(options.Body.String(), localmodels.EmbeddingID) || !strings.Contains(options.Body.String(), localmodels.Gemma3ID) {
		t.Fatal("The picker should list installed chat models only")
	}
	selected := `{"client_request_id":"47d6ee74-6880-4d1f-9f0a-1ce40101bc8e","body":"Summarize this.","model_id":"gemma3-1b-chat"}`
	service.modelErr = errors.New("unavailable inventory")
	call("GET", extensionPrefix+"status", extensionOrigin, grant.Token, "", "", http.StatusServiceUnavailable)
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", selected, http.StatusServiceUnavailable)
	service.modelErr = nil
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", selected, http.StatusCreated)
	if service.input.LocalModelID != localmodels.Gemma3ID || !service.input.LocalOnly {
		t.Fatal("The picker should submit its own on-device model choice")
	}
	service.modelErr = errors.New("inventory changed after admission")
	replay := call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", selected, http.StatusCreated)
	if !strings.Contains(replay.Body.String(), `"id":"chrome"`) || service.starts != 1 {
		t.Fatal("A retry should return the saved turn without starting inference again")
	}
	service.modelErr = nil
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "",
		`{"client_request_id":"73b8421e-6aa9-4925-89bc-f78a7ab3729d","body":"Summarize this.","model_id":"`+localmodels.Qwen15BID+`"}`, http.StatusConflict)
	settings, err := store.GetSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	settings.ActiveModelSet = []persistence.ActiveModelTarget{{ProviderID: localmodels.ProviderID, ModelID: localmodels.ChatID}}
	if err := store.UpdateSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", input, http.StatusCreated)
	expected := chat.ExpectedGenerationTarget{ProviderID: localmodels.ProviderID, ModelID: localmodels.ChatID}
	if service.input.Body != "Summarize this." || !service.input.LocalOnly || service.input.WebSearchEnabled || !service.input.ContinueAfterUnanswered ||
		len(service.input.ExpectedTargets) != 1 || service.input.ExpectedTargets[0] != expected {
		t.Fatal("The extension should submit against the reviewed local model only")
	}
	call("GET", extensionPrefix+"turns/other", extensionOrigin, grant.Token, "", "", http.StatusNotFound)
	call("GET", extensionPrefix+"turns/other/events", extensionOrigin, grant.Token, "", "", http.StatusNotFound)
	call("POST", extensionPrefix+"turns/other/cancel", extensionOrigin, grant.Token, "", "", http.StatusNotFound)
	if service.subscribedID != "" || service.cancelledID != "" {
		t.Fatal("An unrelated turn reached Chat's stream or cancellation")
	}
	call("GET", extensionPrefix+"turns/chrome", extensionOrigin, grant.Token, "", "", http.StatusOK)
	events := call("GET", extensionPrefix+"turns/chrome/events", extensionOrigin, grant.Token, "", "", http.StatusOK)
	if service.subscribedID != "chrome" || !strings.Contains(events.Body.String(), "event: delta") ||
		!strings.Contains(events.Body.String(), "Local answer") {
		t.Fatal("The extension should subscribe to the requested Chat event stream")
	}
	response := call("POST", extensionPrefix+"turns/chrome/cancel", extensionOrigin, grant.Token, "", "", http.StatusOK)
	var stopped extensionTurn
	if err := json.Unmarshal(response.Body.Bytes(), &stopped); err != nil {
		t.Fatal(err)
	}
	if service.cancelledID != "chrome" || stopped.ID != "chrome" || stopped.State != persistence.GenerationBatchStopped {
		t.Fatal("Cancellation should stop and return the requested Chrome turn")
	}
	response = call("GET", extensionPrefix+"turns/chrome", extensionOrigin, grant.Token, "", "", http.StatusOK)
	if !strings.Contains(response.Body.String(), `"state":"stopped"`) {
		t.Fatal("Reading a cancelled turn should report its stopped state")
	}
	if !strings.Contains(options.Body.String(), `"vision":true`) {
		t.Fatal("missing local vision capability")
	}
	call("POST", extensionPrefix+"transcribe/"+localmodels.Gemma3ID, extensionOrigin, grant.Token, "", "{}", http.StatusBadRequest)
	call("POST", extensionPrefix+"reader", extensionOrigin, "", "", "{}", http.StatusUnauthorized)
	call("POST", extensionPrefix+"reader", extensionOrigin, grant.Token, "", `{"page":51,"data":"YWJj"}`, http.StatusUnprocessableEntity)
	call("POST", extensionPrefix+"turns?thread=desktop", extensionOrigin, grant.Token, "", input, http.StatusNotFound)
	tool := extensionPrefix + "tools/text"
	query := `{"body":"Translate","model_id":"gemma3-1b-chat"}`
	call("POST", tool, extensionOrigin, "", "", query, http.StatusUnauthorized)
	call("POST", tool, extensionOrigin, grant.Token, "", `{"body":"Translate","model_id":"remote"}`, http.StatusConflict)
	call("POST", tool, extensionOrigin, grant.Token, "", `{"body":" "}`, http.StatusBadRequest)
	call("POST", tool, extensionOrigin, grant.Token, "", query, http.StatusOK)
	payloadImage := `{"body":"Look at this image","client_request_id":"10ee465a-3a02-4acb-be28-9ed4689a5f48","model_id":"` + localmodels.SmolVLMID + `","png":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="}`
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", strings.Replace(payloadImage, localmodels.SmolVLMID, localmodels.Gemma3ID, 1), http.StatusBadRequest)
	call("POST", extensionPrefix+"turns", extensionOrigin, grant.Token, "", payloadImage, http.StatusCreated)
	if !service.input.LocalOnly || len(service.input.Attachments) != 1 || service.input.Attachments[0].Name != "Chrome.png" || len(service.input.Attachments[0].Data) != 68 {
		t.Fatal("missing vision attachment")
	}
	call("DELETE", pairingRoute, browserOrigin, browserToken, csrf, "", http.StatusNoContent)
	call("GET", extensionPrefix+"status", extensionOrigin, grant.Token, "", "", http.StatusUnauthorized)
}

type extensionChatFixture struct {
	chat.Chat
	input        chat.SendInput
	starts       int
	modelErr     error
	subscribedID string
	cancelledID  string
}

func (fixture *extensionChatFixture) ReadConversationSummary(_ context.Context, id string) (persistence.Conversation, error) {
	return persistence.Conversation{ID: id, Kind: "browser"}, nil
}

func (fixture *extensionChatFixture) BrowserTool(_ context.Context, model, body string) (string, error) {
	if model != localmodels.Gemma3ID || body != "Translate" {
		return "", chat.ErrLocalOnly
	}
	return "Translated", nil
}

func (fixture *extensionChatFixture) LocalModels() ([]localmodels.Status, error) {
	if fixture.modelErr != nil {
		return nil, fixture.modelErr
	}
	var options []localmodels.Status
	for _, id := range []string{localmodels.ChatID, localmodels.Gemma3ID, localmodels.EmbeddingID, localmodels.SmolVLMID} {
		model, err := localmodels.Lookup(id)
		if err != nil {
			return nil, err
		}
		options = append(options, localmodels.Status{Model: model, State: "installed", RuntimeReady: true})
	}
	return options, nil
}

func (fixture *extensionChatFixture) StartGenerationBatch(_ context.Context, input chat.SendInput) (chat.GenerationBatchStart, error) {
	fixture.input = input
	fixture.starts++
	batch, err := fixture.GetGenerationBatch(context.Background(), "chrome")
	return chat.GenerationBatchStart{Batch: batch}, err
}

func (fixture *extensionChatFixture) GetGenerationBatchByClientRequestID(ctx context.Context, id string) (persistence.GenerationBatch, error) {
	if id != fixture.input.ClientRequestID {
		return persistence.GenerationBatch{}, sql.ErrNoRows
	}
	return fixture.GetGenerationBatch(ctx, "chrome")
}

func (fixture *extensionChatFixture) GetGenerationBatch(_ context.Context, id string) (persistence.GenerationBatch, error) {
	batch := persistence.GenerationBatch{
		ID: id, ConversationID: fixture.input.ConversationID, ClientRequestID: fixture.input.ClientRequestID,
		LocalOnly: true, State: persistence.GenerationBatchStreaming,
	}
	if id != "chrome" {
		batch.ConversationID = "unrelated"
	}
	if fixture.cancelledID == id {
		batch.State = persistence.GenerationBatchStopped
	}
	return batch, nil
}

func (fixture *extensionChatFixture) SubscribeGenerationBatch(_ context.Context, id, _ string) (<-chan chat.GenerationEvent, error) {
	fixture.subscribedID = id
	events := make(chan chat.GenerationEvent, 1)
	events <- chat.GenerationEvent{EventID: "1", Type: chat.EventDelta, Delta: "Local answer"}
	close(events)
	return events, nil
}

func (fixture *extensionChatFixture) CancelGenerationBatch(ctx context.Context, id string) (persistence.GenerationBatch, error) {
	fixture.cancelledID = id
	return fixture.GetGenerationBatch(ctx, id)
}
