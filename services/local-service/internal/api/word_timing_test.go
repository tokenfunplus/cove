package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

type timingReviewChat struct {
	fakeChat
	modelManagement
	probes int
}

func (c *timingReviewChat) LocalModels() ([]localmodels.Status, error) {
	return []localmodels.Status{
		{Model: localmodels.Model{ID: localmodels.WhisperSmallID}},
		{Model: localmodels.Model{ID: localmodels.SegmentsID}, State: "not_installed"},
	}, nil
}

func (c *timingReviewChat) WordTimingLocales(context.Context) []string {
	c.probes++
	return []string{"zh_Hant_TW", "en_US"}
}

func TestWordTimingDiscoveryRequiresExplicitBrowserRequest(t *testing.T) {
	host := &timingReviewChat{}
	server := NewServer(Config{Chat: host, Features: &Features{ModelManagement: host}, LaunchToken: "launch-token"})
	token, _ := launchBrowserSession(t, server)
	get := func(query, session string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:47123/api/local-models"+query, nil)
		req.Header.Set("X-Cove-Session-Token", session)
		response := httptest.NewRecorder()
		server.Handler().ServeHTTP(response, req)
		return response
	}
	if w := get("?word_timing=1", ""); w.Code != http.StatusUnauthorized || host.probes != 0 {
		t.Fatal("untrusted request queried language assets")
	}
	for _, query := range []string{"", "?word_timing=0", "?word_timing=true", "?word_timing=1&word_timing=0"} {
		w := get(query, token)
		if w.Code != http.StatusOK || strings.Contains(w.Body.String(), "word_timing") || host.probes != 0 {
			t.Fatalf("unexpected discovery on ordinary inventory %q", query)
		}
	}
	w := get("?word_timing=1", token)
	var statuses []localmodels.Status
	if w.Code != http.StatusOK || w.Header().Get("Cache-Control") != "no-store" || host.probes != 1 ||
		json.Unmarshal(w.Body.Bytes(), &statuses) != nil || len(statuses) != 2 || statuses[0].WordTiming != nil ||
		!slices.Equal(statuses[1].WordTiming, []string{"zh_Hant_TW", "en_US"}) || statuses[1].State != "not_installed" {
		t.Fatal("expected installed languages only on the segments status")
	}
	if w = get("", token); strings.Contains(w.Body.String(), "word_timing") || host.probes != 1 {
		t.Fatal("language discovery leaked into later model inventories")
	}
}
