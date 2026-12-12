package appruntime

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"sync"
	"time"
)

const updatesURL = "https://www.hicove.io/apps/updates.json"

type catalogVersion struct {
	Publisher    string   `json:"publisher"`
	App          string   `json:"app"`
	Version      string   `json:"version"`
	MinHost      string   `json:"minHost"`
	Capabilities []string `json:"capabilities"`
	Features     []string `json:"features"`
}

type AppUpdate struct {
	From     string   `json:"from"`
	Version  string   `json:"version"`
	Features []string `json:"features"`
	Added    []string `json:"added"`
	Removed  []string `json:"removed"`
}

type updateCatalog struct {
	sync.Mutex
	releases []catalogVersion
	expires  time.Time
}

var errCatalog = errors.New("app updates are unavailable. Try again later")

// Fetch a common metadata snapshot, never an app-specific URL. No session
// headers, cookies, inventory or package bytes cross this boundary.
func fetchCatalog(ctx context.Context, transport http.RoundTripper) ([]catalogVersion, error) {
	client := http.Client{Transport: transport, Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, updatesURL, nil)
	if err != nil {
		return nil, errCatalog
	}
	response, err := client.Do(req)
	if err != nil {
		return nil, errCatalog
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, errCatalog
	}
	const limit = 2 << 20
	data, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	var feed struct {
		Format   int              `json:"format"`
		Releases []catalogVersion `json:"releases"`
	}
	if err != nil || len(data) > limit || json.Unmarshal(data, &feed) != nil || feed.Format != 1 || feed.Releases == nil {
		return nil, errCatalog
	}
	for _, r := range feed.Releases {
		if !identifier.MatchString(r.Publisher) || !identifier.MatchString(r.App) || !version.MatchString(r.Version) {
			return nil, errCatalog
		}
	}
	return feed.Releases, nil
}

func (c *updateCatalog) snapshot(ctx context.Context) ([]catalogVersion, error) {
	c.Lock()
	defer c.Unlock()
	if time.Now().Before(c.expires) {
		return c.releases, nil
	}
	releases, err := fetchCatalog(ctx, nil)
	if err != nil {
		return nil, err
	}
	c.releases = releases
	c.expires = time.Now().Add(time.Minute)
	return releases, nil
}

func (s *Service) Updates(ctx context.Context) (map[string]AppUpdate, error) {
	rows, err := s.List()
	if err != nil || len(rows) == 0 {
		return map[string]AppUpdate{}, err
	}
	releases, err := s.catalog.snapshot(ctx)
	if err != nil {
		return nil, err
	}
	return availableUpdates(rows, releases), nil
}

func difference(values, prior []string) []string {
	out := []string{}
	for _, v := range values {
		if !slices.Contains(prior, v) {
			out = append(out, v)
		}
	}
	return out
}

func availableUpdates(rows []Installed, releases []catalogVersion) map[string]AppUpdate {
	out := map[string]AppUpdate{}
	for _, row := range rows {
		m := row.Manifest
		var best catalogVersion
		var previous []string
		for _, r := range releases {
			if r.Publisher != m.Publisher || r.App != m.App {
				continue
			}
			if r.Version == m.Version {
				previous = r.Features
				continue
			}
			if checkHostVersion(r.MinHost) != nil || !newer(r.Version, m.Version) {
				continue
			}
			if best.Version == "" || newer(r.Version, best.Version) {
				best = r
			}
		}
		if best.Version != "" {
			out[row.ID] = AppUpdate{From: m.Version, Version: best.Version, Features: difference(best.Features, previous), Added: difference(best.Capabilities, m.Capabilities), Removed: difference(m.Capabilities, best.Capabilities)}
		}
	}
	return out
}
