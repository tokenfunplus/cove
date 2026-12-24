// Package intentupdate installs compatible, data-only model revisions on request.
// It has no access to drafts, personal training examples or installed app data.
package intentupdate

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"path"
	"strings"
	"sync"
	"time"

	intent "github.com/tokenfunplus/cove-intent"
	"github.com/tokenfunplus/cove/services/local-service/internal/downloadnetwork"
)

const (
	registry = "https://raw.githubusercontent.com/tokenfunplus/cove-intent/main/release/"
	hubModel = "TokenFunPlus/cove-intent"
	weights  = "https://huggingface.co/" + hubModel + "/resolve/main/model.json"
)

var (
	ErrInvalid     = errors.New("invalid intent release")
	ErrState       = errors.New("intent installation state changed")
	ErrBusy        = errors.New("intent update already in progress")
	ErrUnavailable = errors.New("intent update unavailable")
)

type Store interface {
	Load() ([]byte, error)
	Save(context.Context, []byte) error
	Remove() error
}

type Status struct {
	Revision  uint32 `json:"revision"`
	Installed bool   `json:"installed"`
}

type Service struct {
	op       sync.Mutex
	mu       sync.RWMutex
	status   Status
	store    Store
	activate func(*intent.Model)
	client   func(*http.Client) (*http.Client, func(), error)
}

// New reads the machine cache once. Startup and chat never access a registry.
func New(store Store, network *downloadnetwork.Service, activate func(*intent.Model)) *Service {
	s := &Service{store: store, activate: activate, client: network.Client}
	if data, err := store.Load(); err == nil {
		if m, rev, err := intent.Decode(data); err == nil {
			s.activateModel(m, rev)
		}
	}
	return s
}

func (s *Service) activateModel(m *intent.Model, revision uint32) Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.activate(m)
	s.status = Status{Revision: revision, Installed: m != nil}
	return s.status
}

func (s *Service) Status() Status {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.status
}

func (s *Service) Remove() (Status, error) {
	if !s.op.TryLock() {
		return Status{}, ErrBusy
	}
	defer s.op.Unlock()
	if err := s.store.Remove(); err != nil {
		return Status{}, err
	}
	return s.activateModel(nil, 0), nil
}

// Hub may redirect a small file to its same-repository commit cache.
func allowModelCache(r *http.Request, via []*http.Request) error {
	if len(via) != 1 || via[0].URL.String() != weights || r.URL.User != nil || r.URL.Scheme != "https" ||
		r.URL.Host != "huggingface.co" || path.Clean(r.URL.Path) != r.URL.Path ||
		!strings.HasPrefix(r.URL.Path, "/api/resolve-cache/models/"+hubModel+"/") || !strings.HasSuffix(r.URL.Path, "/model.json") {
		return http.ErrUseLastResponse
	}
	r.Header.Del("Referer")
	return nil
}

func (s *Service) Install(ctx context.Context) (Status, error) {
	return s.download(ctx, false)
}

func (s *Service) Update(ctx context.Context) (Status, error) {
	return s.download(ctx, true)
}

func (s *Service) download(ctx context.Context, updating bool) (Status, error) {
	if !s.op.TryLock() {
		return Status{}, ErrBusy
	}
	defer s.op.Unlock()
	// A stale update request must never reinstall a model after removal.
	if s.Status().Installed != updating {
		return Status{}, ErrState
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	client, closeClient, err := s.client(&http.Client{CheckRedirect: allowModelCache})
	if err != nil {
		return Status{}, ErrUnavailable
	}
	defer closeClient()
	meta, err := fetch(ctx, client, registry+"manifest.json", 1024)
	if err != nil {
		return Status{}, err
	}
	var remote intent.Manifest
	dec := json.NewDecoder(bytes.NewReader(meta))
	dec.DisallowUnknownFields()
	if dec.Decode(&remote) != nil || dec.Decode(new(any)) != io.EOF || remote.Format != intent.Format || remote.Revision == 0 || len(remote.SHA256) != 64 {
		return Status{}, ErrInvalid
	}
	if _, err := hex.DecodeString(remote.SHA256); err != nil {
		return Status{}, ErrInvalid
	}
	if current := s.Status(); remote.Revision <= current.Revision {
		return current, nil
	}
	// Leave time for the official copy on networks that cannot reach the Hub.
	mirrorCtx, stop := context.WithTimeout(ctx, 6*time.Second)
	data, err := fetch(mirrorCtx, client, weights, intent.MaxModelBytes)
	stop()
	// The public GitHub release is the trust root and a fallback if the
	// mirror is unavailable or has not caught up with the latest manifest.
	if (err != nil || intent.Digest(data) != remote.SHA256) && ctx.Err() == nil {
		data, err = fetch(ctx, client, registry+"model.json", intent.MaxModelBytes)
	}
	if err != nil {
		return Status{}, err
	}
	if intent.Digest(data) != remote.SHA256 {
		return Status{}, ErrInvalid
	}
	model, revision, err := intent.Decode(data)
	if err != nil || revision != remote.Revision {
		return Status{}, ErrInvalid
	}
	if err := s.store.Save(ctx, data); err != nil {
		return Status{}, err
	}
	return s.activateModel(model, revision), nil
}

func fetch(ctx context.Context, client *http.Client, url string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, ErrUnavailable
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, ErrUnavailable
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, ErrUnavailable
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil {
		return nil, ErrUnavailable
	}
	if int64(len(data)) > limit {
		return nil, ErrInvalid
	}
	return data, nil
}
