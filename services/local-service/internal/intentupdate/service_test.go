package intentupdate

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	intent "github.com/tokenfunplus/cove-intent"
	"github.com/tokenfunplus/cove/services/local-service/internal/downloadnetwork"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type transport func(*http.Request) (*http.Response, error)

func (t transport) RoundTrip(r *http.Request) (*http.Response, error) { return t(r) }

func mock(s *Service, t *testing.T, get func(string) []byte) {
	s.client = func(c *http.Client) (*http.Client, func(), error) {
		c.Transport = transport(func(r *http.Request) (*http.Response, error) {
			if r.Method != "GET" || r.Body != nil || len(r.Header) != 0 {
				t.Fatal("unexpected request metadata")
			}
			data := get(r.URL.String())
			if data == nil {
				return nil, errors.New("offline")
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(data))}, nil
		})
		return c, func() {}, nil
	}
}

func TestInstallRestartRemove(t *testing.T) {
	root := t.TempDir()
	store := persistence.IntentModelFile{Root: root}
	network := downloadnetwork.New(persistence.DownloadNetworkFile{Root: root}, nil)
	var active *intent.Model
	open := func() *Service { return New(store, network, func(m *intent.Model) { active = m }) }
	s := open()
	if active != nil || s.Status().Installed {
		t.Fatal("should start offline")
	}
	data, m, err := intent.Export(1)
	if err != nil {
		t.Fatal(err)
	}
	meta, _ := json.Marshal(m)
	calls := 0
	mock(s, t, func(url string) []byte {
		calls++
		switch url {
		case registry + "manifest.json":
			return meta
		case weights:
			return nil
		case registry + "model.json":
			return data
		default:
			t.Fatal("unexpected host")
			return nil
		}
	})
	if _, err := s.Update(t.Context()); !errors.Is(err, ErrState) || calls != 0 {
		t.Fatal("unexpected update without install")
	}
	got, err := s.Install(t.Context())
	if err != nil || !got.Installed || got.Revision != m.Revision || active == nil || calls != 3 {
		t.Fatal(got, err, calls)
	}
	if _, err := s.Install(t.Context()); !errors.Is(err, ErrState) || calls != 3 {
		t.Fatal("unexpected duplicate installation")
	}
	if next, err := s.Update(t.Context()); err != nil || next != got || calls != 4 {
		t.Fatal("redundant download")
	}
	active = nil
	s = open()
	if s.Status() != got || active == nil {
		t.Fatal("cache lost on restart")
	}
	if _, err = s.Remove(); err != nil || active != nil || open().Status().Installed {
		t.Fatal("remove failed", err)
	}
	if _, err = s.Update(t.Context()); !errors.Is(err, ErrState) {
		t.Fatal("update reinstalled a removed model")
	}
	if err = store.Save(t.Context(), data); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, "cove-intent.model")
	f, err := os.Stat(path)
	if err != nil || f.Mode().Perm() != 0600 {
		t.Fatal("incorrect model permissions")
	}
	if err = os.WriteFile(path, append([]byte("bad digest\n"), data...), 0600); err != nil {
		t.Fatal(err)
	}
	if open().Status().Installed {
		t.Fatal("used corrupted cache")
	}
}

func TestBadReleasesNeverReplaceActiveModel(t *testing.T) {
	root := t.TempDir()
	store := persistence.IntentModelFile{Root: root}
	original, old, err := intent.Export(intent.BundledRevision() + 1)
	if err != nil {
		t.Fatal(err)
	}
	if err = store.Save(t.Context(), original); err != nil {
		t.Fatal(err)
	}
	activations := 0
	s := New(store, nil, func(*intent.Model) { activations++ })
	data, m, err := intent.Export(old.Revision + 1)
	if err != nil {
		t.Fatal(err)
	}
	manifest := func(value intent.Manifest) []byte { b, _ := json.Marshal(value); return b }
	mismatched := m
	mismatched.Revision++
	malformed := m
	malformed.SHA256 = intent.Digest([]byte("{}"))
	for _, c := range []struct {
		name       string
		meta, body []byte
	}{
		{"offline", nil, nil}, {"bad digest", manifest(m), original}, {"wrong revision", manifest(mismatched), data},
		{"oversized", manifest(m), make([]byte, intent.MaxModelBytes+1)}, {"bad model", manifest(malformed), []byte("{}")},
		{"unknown format", bytes.ReplaceAll(manifest(m), []byte(intent.Format), []byte("v99")), data},
		{"extra data", append(manifest(m), '0'), data},
	} {
		t.Run(c.name, func(t *testing.T) {
			mock(s, t, func(u string) []byte {
				if u == registry+"manifest.json" {
					return c.meta
				}
				return c.body
			})
			if _, err := s.Update(t.Context()); err == nil {
				t.Fatal("accepted invalid release")
			}
			b, err := store.Load()
			if err != nil || !bytes.Equal(b, original) || activations != 1 || s.Status().Revision != old.Revision {
				t.Fatal("changed working release")
			}
		})
	}
	mock(s, t, func(u string) []byte {
		if u != registry+"manifest.json" {
			t.Fatal("downloaded old version")
		}
		return manifest(intent.Manifest{Format: intent.Format, Revision: 1, SHA256: m.SHA256})
	})
	if status, err := s.Update(t.Context()); err != nil || status.Revision != old.Revision {
		t.Fatal("downgrade", err)
	}
	s.op.Lock()
	defer s.op.Unlock()
	if _, err := s.Remove(); !errors.Is(err, ErrBusy) {
		t.Fatal("racing removal")
	}
	if _, err := s.Update(context.Background()); !errors.Is(err, ErrBusy) {
		t.Fatal("racing update")
	}
}

func TestRestrictedRedirect(t *testing.T) {
	source, _ := http.NewRequest("GET", "https://huggingface.co/TokenFunPlus/cove-intent/resolve/main/model.json", nil)
	for _, url := range []string{
		"https://other.example/model.json",
		"http://huggingface.co/api/resolve-cache/models/TokenFunPlus/cove-intent/commit/model.json",
		"https://huggingface.co/api/resolve-cache/models/another-owner/cove-intent/commit/model.json",
		"https://huggingface.co/api/resolve-cache/models/TokenFunPlus/cove-intent-other/commit/model.json",
		"https://huggingface.co/not-our-repository",
	} {
		r, _ := http.NewRequest("GET", url, nil)
		if allowModelCache(r, []*http.Request{source}) == nil {
			t.Fatal("unsafe redirect")
		}
	}
	r, _ := http.NewRequest("GET", "https://huggingface.co/api/resolve-cache/models/TokenFunPlus/cove-intent/commit/model.json", nil)
	if err := allowModelCache(r, []*http.Request{source}); err != nil {
		t.Fatal(err)
	}
}

type readOnlyCache struct{ Store }

func (readOnlyCache) Save(context.Context, []byte) error { return errors.New("disk full") }

func TestVerifiedMirrorNeedsDurableSaveBeforeActivation(t *testing.T) {
	data, manifest, err := intent.Export(intent.BundledRevision() + 1)
	if err != nil {
		t.Fatal(err)
	}
	meta, _ := json.Marshal(manifest)
	original := persistence.IntentModelFile{Root: t.TempDir()}
	var active *intent.Model
	s := New(readOnlyCache{original}, nil, func(m *intent.Model) { active = m })
	mock(s, t, func(url string) []byte {
		switch url {
		case registry + "manifest.json":
			return meta
		case weights:
			return data
		default:
			t.Fatal("unexpected fallback")
			return nil
		}
	})
	if _, err := s.Install(t.Context()); err == nil || active != nil || s.Status().Installed {
		t.Fatal("installed after write failure")
	}
	s.store = original
	if got, err := s.Install(t.Context()); err != nil || got.Revision != manifest.Revision || active == nil {
		t.Fatal("verified model was not activated", err)
	}
}
