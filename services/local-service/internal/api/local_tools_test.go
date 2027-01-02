package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

type reviewedToolChat struct {
	fakeChat
	run func()
}

func (c *reviewedToolChat) RunLocalTool(_ context.Context, _ string, _ localmodels.ToolInput) (localmodels.ToolResult, error) {
	c.run()
	return localmodels.ToolResult{Cells: []localmodels.Cell{{Text: "reviewed cell"}}}, nil
}

func TestAppToolRequiresCurrentGrantBeforeAndAfterInference(t *testing.T) {
	runtime, app := installImageReviewApp(t, "local.table")
	calls := 0
	host := &reviewedToolChat{run: func() { calls++ }}
	server := &Server{browserAppsRuntime: runtime, features: Features{Tools: host}}
	call := func(method string) *httptest.ResponseRecorder {
		data, _ := json.Marshal(map[string]any{"generation": app.Generation, "revision": app.Revision})
		r := httptest.NewRequest("POST", "/", bytes.NewReader(data))
		r.SetPathValue("copy", app.ID)
		r.SetPathValue("operation", method)
		w := httptest.NewRecorder()
		server.runLocalTool(w, r)
		return w
	}
	if w := call("local.layout"); w.Code == 200 || calls != 0 {
		t.Fatal("another tool grant authorized page analysis")
	}
	if w := call("local.table"); w.Code != 200 || calls != 1 || !strings.Contains(w.Body.String(), "reviewed cell") || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("approved request failed")
	}
	host.run = func() {
		calls++
		if _, err := runtime.Configure(app.ID, app.Revision, app.Name, true, nil, false, "", "", nil); err != nil {
			t.Fatal(err)
		}
	}
	if w := call("local.table"); w.Code == 200 || calls != 2 || strings.Contains(w.Body.String(), "reviewed cell") {
		t.Fatal("a revoked copy received a result")
	}
	if w := call("local.table"); w.Code == 200 || calls != 2 {
		t.Fatal("the revoked operation ran again")
	}
}
