package api

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type webpageReviewChat struct {
	fakeChat
	read func(string) (chat.AppWebpage, error)
}

func (s *webpageReviewChat) ReadAppWebpage(_ context.Context, url string) (chat.AppWebpage, error) {
	return s.read(url)
}

func TestBrowserReadWebpageChecksGrantBeforeFetchAndDelivery(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	rt := appruntime.New(store, nil, nil, nil)
	grants := []string{"web.readPage"}
	manifest, _ := json.Marshal(appruntime.Manifest{Format: appruntime.Format, Publisher: "test", App: "reader", Name: "Reader", Version: "1.0.0", Entry: "index.html", Capabilities: grants})
	pkg, err := appruntime.FromFiles(map[string][]byte{"manifest.json": manifest, "index.html": []byte("<title>Reader</title>")})
	if err != nil {
		t.Fatal(err)
	}
	preview, err := rt.Preview("owner", pkg)
	if err != nil {
		t.Fatal(err)
	}
	app, err := rt.Install(t.Context(), "owner", preview.ID, "", "Reader", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	host := &webpageReviewChat{}
	s := &Server{browserAppsRuntime: rt, features: Features{Webpage: host}}
	url := "https://example.org/article"
	call := func() *httptest.ResponseRecorder {
		body, _ := json.Marshal(map[string]any{"generation": app.Generation, "revision": app.Revision, "url": url})
		r := httptest.NewRequest("POST", "/", strings.NewReader(string(body)))
		r.SetPathValue("copy", app.ID)
		w := httptest.NewRecorder()
		s.browserReadWebpage(w, r)
		return w
	}
	if reply := call(); reply.Code != 400 || !strings.Contains(reply.Body.String(), "allow web.readPage") {
		t.Fatalf("missing grant: %s", reply.Body)
	}
	app, err = rt.Configure(app.ID, app.Revision, app.Name, true, grants, false, "", "", nil)
	if err != nil {
		t.Fatal(err)
	}
	output := chat.AppWebpage{URL: url, Title: "Article", Text: "Readable article"}
	host.read = func(got string) (chat.AppWebpage, error) {
		if got != url {
			t.Fatalf("unexpected URL %q", got)
		}
		return output, nil
	}
	var result chat.AppWebpage
	if reply := call(); reply.Code != 200 || json.Unmarshal(reply.Body.Bytes(), &result) != nil || result != output {
		t.Fatalf("approved result: %s", reply.Body)
	}
	host.read = func(string) (chat.AppWebpage, error) {
		_, err := rt.Configure(app.ID, app.Revision, app.Name, true, nil, false, "", "", nil)
		return output, err
	}
	if reply := call(); reply.Code != 400 || strings.Contains(reply.Body.String(), output.Text) {
		t.Fatalf("stale review: %s", reply.Body)
	}
}
