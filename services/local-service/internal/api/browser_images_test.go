package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type imageReviewChat struct {
	fakeChat
	generate func() ([]byte, error)
}

func (s *imageReviewChat) GenerateLocalImage(context.Context, string, string) ([]byte, error) {
	return s.generate()
}

func (s *imageReviewChat) RecognizeLocalImage(context.Context, string, string, []byte) (string, error) {
	panic("recognition must be denied before inference")
}

func installImageReviewApp(t *testing.T, extraGrants ...string) (*appruntime.Service, appruntime.Installed) {
	t.Helper()
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	rt := appruntime.New(store, nil, nil, nil)
	grants := append([]string{"images.generate", "images.extractText", "images.removeBackground"}, extraGrants...)
	raw, _ := json.Marshal(appruntime.Manifest{Format: appruntime.Format, Publisher: "test", App: "images", Name: "Images", Version: "1.0.0", Entry: "index.html", Capabilities: append(grants, "images.recognize")})
	pkg, err := appruntime.FromFiles(map[string][]byte{"manifest.json": raw, "index.html": []byte("<title>Images</title>")})
	if err != nil {
		t.Fatal(err)
	}
	preview, err := rt.Preview("test", pkg)
	if err != nil {
		t.Fatal(err)
	}
	app, err := rt.Install(context.Background(), "test", preview.ID, "", "Images", grants, nil)
	if err != nil {
		t.Fatal(err)
	}
	return rt, app
}

func TestBrowserImageRejectsMissingGrantAndChangedReview(t *testing.T) {
	rt, app := installImageReviewApp(t)
	host := &imageReviewChat{}
	s := &Server{browserAppsRuntime: rt, features: Features{Vision: host, Images: host}}
	call := func(op string) *httptest.ResponseRecorder {
		body, _ := json.Marshal(map[string]any{"generation": app.Generation, "revision": app.Revision, "model": "sd-turbo", "prompt": "A boat"})
		r := httptest.NewRequest("POST", "/", strings.NewReader(string(body)))
		r.SetPathValue("copy", app.ID)
		r.SetPathValue("operation", op)
		w := httptest.NewRecorder()
		s.browserImage(w, r)
		return w
	}
	if reply := call("recognize"); reply.Code != 400 || !strings.Contains(reply.Body.String(), "allow images.recognize") {
		t.Fatalf("recognition without grant: %d %s", reply.Code, reply.Body)
	}
	for _, op := range []string{"extractText", "removeBackground", "other"} {
		if reply := call(op); reply.Code != 400 || !strings.Contains(reply.Body.String(), "Unsupported image operation.") {
			t.Errorf("unsupported image operation %s: %d %s", op, reply.Code, reply.Body)
		}
	}
	calls := 0
	host.generate = func() ([]byte, error) {
		calls++
		return []byte("reviewed result"), nil
	}
	if reply := call("generate"); calls != 1 || reply.Code != 200 || !strings.Contains(reply.Body.String(), "png_base64") {
		t.Fatalf("valid generation: %d %s", reply.Code, reply.Body)
	}
	host.generate = func() ([]byte, error) {
		calls++
		_, err := rt.Configure(app.ID, app.Revision, app.Name, true, nil, false, "", "", nil)
		return []byte("private result"), err
	}
	if reply := call("generate"); calls != 2 || reply.Code != 400 || strings.Contains(reply.Body.String(), "png_base64") {
		t.Fatalf("unexpected result after revocation: %d %s", reply.Code, reply.Body)
	}
}

func TestBrowserPixelGenerationChecksApprovalAfterInference(t *testing.T) {
	const model = "ubanova-32"
	for _, tc := range []struct {
		name   string
		code   string
		change func(context.Context, *appruntime.Service, appruntime.Installed, uint64) error
	}{
		{"restored database", "refresh_required", func(ctx context.Context, rt *appruntime.Service, app appruntime.Installed, _ uint64) error {
			snapshot, err := rt.Snapshot(ctx, app.ID)
			if err != nil {
				return err
			}
			expected := persistence.BrowserDatabaseVersion{Generation: app.Generation, ReleaseID: app.ReleaseID}
			_, err = rt.Store.ImportDatabase(ctx, app.ID, expected, snapshot)
			return err
		}},
		{"replaced approval", "stale_pixel_approval", func(_ context.Context, rt *appruntime.Service, app appruntime.Installed, approval uint64) error {
			_, err := rt.SetPixelModel(app.ID, app.Generation, app.Revision, model, approval)
			return err
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rt, app := installImageReviewApp(t)
			approval, err := rt.SetPixelModel(app.ID, app.Generation, app.Revision, model, 0)
			if err != nil {
				t.Fatal(err)
			}
			inferred := false
			host := &imageReviewChat{generate: func() ([]byte, error) {
				inferred = true
				if err := tc.change(t.Context(), rt, app, approval); err != nil {
					t.Fatal(err)
				}
				return []byte("private result"), nil
			}}
			s := &Server{browserAppsRuntime: rt, features: Features{Vision: host, Images: host}}
			body, _ := json.Marshal(map[string]any{
				"generation": app.Generation, "revision": app.Revision, "model": model,
				"approvalRevision": approval, "prompt": "A boat",
			})
			r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(string(body)))
			r.SetPathValue("copy", app.ID)
			r.SetPathValue("operation", "generate-pixel")
			w := httptest.NewRecorder()
			s.browserImage(w, r)
			if !inferred || w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), tc.code) ||
				strings.Contains(w.Body.String(), "png_base64") {
				t.Fatalf("unexpected post-inference response: ran=%v, status=%d, body=%s", inferred, w.Code, w.Body)
			}
		})
	}
}
