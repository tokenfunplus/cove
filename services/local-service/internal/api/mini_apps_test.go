package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/appcatalog"
	"github.com/tokenfunplus/cove/services/local-service/internal/miniapps"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestMiniAppInstallationNativeImportAndChatSnapshot(t *testing.T) {
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "test.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	server := NewServer(Config{Store: store, LaunchToken: "launch-token", ControlToken: "launcher-control"})
	token, csrf := launchBrowserSession(t, server)
	handler := server.Handler()
	call := func(method, path string, body any, credentials string, want int, out any) {
		t.Helper()
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(method, "http://127.0.0.1:47123"+path, strings.NewReader(string(raw)))
		switch credentials {
		case "browser":
			r.Header.Set("Origin", "http://127.0.0.1:47123")
			r.Header.Set("X-Cove-Session-Token", token)
			r.Header.Set("X-Cove-CSRF-Token", csrf)
		case "launcher":
			r.Header.Set("X-Cove-Control-Token", "launcher-control")
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s = %d, want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		if out != nil {
			if err := json.Unmarshal(w.Body.Bytes(), out); err != nil {
				t.Fatal(err)
			}
		}
	}
	var presence struct {
		HasMiniApps bool `json:"has_mini_apps"`
	}
	call("GET", "/api/session", nil, "browser", 200, &presence)
	if presence.HasMiniApps {
		t.Fatal("empty workspace reported installed apps")
	}
	const base = "/api/mini-apps"
	var catalog struct{ Packages []appcatalog.Entry }
	call("GET", base+"/catalog", nil, "none", 401, nil)
	call("GET", base+"/catalog", nil, "browser", 200, &catalog)
	if len(catalog.Packages) != 0 {
		t.Fatal("production catalog contains app business packages")
	}
	raw, err := os.ReadFile("../appcatalog/testdata/legacy-releases/japanese-review-book.coveapp")
	if err != nil {
		t.Fatal(err)
	}
	release, err := server.apps.Install(t.Context(), raw, "builtin")
	if err != nil {
		t.Fatal(err)
	}
	var instance miniapps.Instance
	call("POST", base+"/instances", miniapps.CreateRequest{ReleaseID: release.ID, Name: "Book", Grants: release.Package.Capabilities}, "browser", 200, &instance)
	call("GET", "/api/session", nil, "browser", 200, &presence)
	if !presence.HasMiniApps {
		t.Fatal("session did not report installed apps")
	}
	prefix := base + "/instances/" + instance.ID
	var choices []selectionTarget
	privateSelection := "/internal/control/mini-app-selection"
	call("POST", privateSelection+"/targets", nil, "none", 401, nil)
	call("POST", privateSelection+"/targets", nil, "browser", 401, nil)
	call("POST", privateSelection+"/targets", nil, "launcher", 200, &choices)
	for _, target := range choices {
		if target.Field == "source" || target.Field == "sourceTitle" {
			t.Fatal("native picker exposed an internal source binding", target)
		}
	}
	if len(choices) == 0 {
		t.Fatal("no eligible native selection action")
	}
	stage := map[string]any{"target": choices[0], "text": "Native fixture"}
	var firstSelection, secondSelection struct{ ID string }
	call("POST", privateSelection+"/stage", stage, "launcher", 200, &firstSelection)
	call("POST", privateSelection+"/stage", map[string]any{"target": choices[0], "text": "Second fixture"}, "launcher", 200, &secondSelection)
	var pending struct {
		ID      string
		Pending bool
		Target  selectionTarget
	}
	call("GET", prefix+"/native-selection?selection="+firstSelection.ID, nil, "browser", 200, &pending)
	if !pending.Pending || pending.Target != choices[0] {
		t.Fatal("wrong selection target")
	}
	var selected struct{ Text string }
	call("POST", prefix+"/native-selection", map[string]string{"id": pending.ID}, "browser", 200, &selected)
	if selected.Text != "Native fixture" {
		t.Fatal("missing selected text")
	}
	call("POST", prefix+"/native-selection", map[string]string{"id": pending.ID}, "browser", 409, nil)
	call("GET", prefix+"/native-selection?selection="+secondSelection.ID+"&view="+choices[0].View, nil, "browser", 200, &pending)
	call("POST", prefix+"/native-selection", map[string]string{"id": pending.ID}, "browser", 200, &selected)
	if selected.Text != "Second fixture" {
		t.Fatal("a later native selection replaced a pending selection")
	}
	call("POST", privateSelection+"/stage", stage, "launcher", 200, nil)
	var file struct{ ID, URL string }
	call("POST", prefix+"/files", nil, "browser", 200, &file)
	private := "/internal/control/mini-app-files/" + file.ID
	call("POST", private+"/claim", nil, "none", 401, nil)
	call("POST", private+"/claim", nil, "browser", 401, nil)
	call("POST", private+"/claim", nil, "launcher", 200, nil)
	call("POST", private+"/claim", nil, "launcher", 409, nil)
	call("POST", private+"/renew", nil, "launcher", 200, nil)
	call("POST", private+"/finish", pickedText{State: "completed", Name: "notes.txt", Text: "example passage"}, "launcher", 200, nil)
	var content pickedText
	call("GET", prefix+"/files/"+file.ID, nil, "browser", 200, &content)
	if content.Text != "example passage" {
		t.Fatal("missing scoped file result")
	}
	var rows miniapps.Result
	call("POST", prefix+"/actions/review.listDue", miniapps.Invocation{OperationID: uuid.NewString(), Surface: "chat", Inputs: map[string]any{}}, "browser", 200, &rows)
	if len(rows.Records) == 0 {
		t.Fatal("missing seeded due records")
	}
	row := rows.Records[0]
	request := miniapps.AttachmentRequest{Action: "review.listDue", Surface: "chat", Inputs: map[string]any{}, Records: []miniapps.RecordRef{{ID: row.ID, Revision: row.Revision}}}
	var snapshot miniapps.Attachment
	call("POST", prefix+"/attach", request, "browser", 200, &snapshot)
	if len(snapshot.Records) != 1 || snapshot.Records[0].ID != row.ID || snapshot.ReleaseID != release.ID {
		t.Fatal("unexpected selected snapshot")
	}
	call("POST", prefix+"/settings", miniapps.ConfigRequest{Revision: instance.Revision, Enabled: true, Grants: []string{"records.query"}}, "browser", 200, nil)
	call("POST", prefix+"/attach", request, "browser", 403, nil)
	call("GET", prefix+"/native-selection", nil, "browser", 403, nil)
	call("POST", privateSelection+"/stage", stage, "launcher", 403, nil)
	var caps struct{ Capabilities map[string]string }
	call("GET", prefix+"/capabilities", nil, "browser", 200, &caps)
	if caps.Capabilities["records.query"] != "available" || caps.Capabilities["ai.generate"] != "denied" {
		t.Fatal("capability readiness did not apply grants")
	}
	call("GET", prefix+"/files/"+file.ID, nil, "browser", 403, nil)
	if n, err := store.ListConversations(context.Background()); err != nil || len(n) > 0 {
		t.Fatal("app operation affected chat history", err)
	}
}

func TestMiniAppLaunchTargetIsLocal(t *testing.T) {
	id := uuid.NewString()
	for raw, want := range map[string]string{
		"instance=" + id + "&view=home":                           "/apps/" + id + "/home",
		"instance=" + id + "&view=main&surface=app-window":        "/apps/" + id + "/main?surface=app-window",
		"instance=" + id + "&view=..%2Fescape&surface=app-window": "/apps",
		"publisher=cove&app=review&version=1.0.0":                 "/apps/install/cove/review?version=1.0.0",
		"instance=" + id + "&view=..%2Fescape":                    "/apps",
		"publisher=https%3A%2F%2Foutside&app=bad":                 "/apps",
	} {
		r := httptest.NewRequest(http.MethodGet, "http://127.0.0.1/launch?"+raw, nil)
		if got := appDestination(r); got != want {
			t.Fatalf("got %q want %q", got, want)
		}
	}
}
