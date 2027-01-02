package api

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/workspace"
)

func TestSettingsPartialUpdatesAndConflicts(t *testing.T) {
	db, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	s := NewServer(Config{Store: db})
	patch := func(body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		s.updateSettings(w, httptest.NewRequest("PATCH", "/api/settings", strings.NewReader(body)))
		return w
	}
	save := func(body string) workspace.Snapshot {
		t.Helper()
		w := patch(body)
		var v workspace.Snapshot
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &v) != nil || len(v.Revision) != 64 {
			t.Fatalf("settings write status %d", w.Code)
		}
		return v
	}
	initial, err := s.preferences.Read(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	a := save(fmt.Sprintf(`{"revision":%q,"active_model_set":[{"provider_id":"test","model_id":"A"}],"max_tokens":120,"temperature":0.2}`, initial.Revision))
	b := save(fmt.Sprintf(`{"revision":%q,"active_model_set":[{"provider_id":"test","model_id":"B"}]}`, a.Revision))
	if w := patch(fmt.Sprintf(`{"revision":%q,"theme":"dark","active_model_set":[{"provider_id":"test","model_id":"A"}]}`, a.Revision)); w.Code != 409 || responseErrorCode(t, w) != "settings_changed" {
		t.Fatal("stale write accepted")
	}
	current := save(fmt.Sprintf(`{"revision":%q,"theme":"dark","max_tokens":null,"top_p":0}`, b.Revision))
	if current.ActiveModelSet[0].ModelID != "B" || current.Theme != "dark" || current.MaxTokens != nil || *current.TopP != 0 || *current.Temperature != 0.2 {
		t.Fatal("fields were not independently merged")
	}
	cleared := save(fmt.Sprintf(`{"revision":%q,"active_model_set":[]}`, current.Revision))
	if len(cleared.ActiveModelSet) != 0 {
		t.Fatal("legacy target reappeared")
	}
	for _, body := range []string{`null`, `{}`, `{"locale":null}`, `{"theme":"dark"}{}`, `{"system_prompt":null}`, `{"revision":""}`, `{"active_model_set":null}`, `{"theme":"light"}`, fmt.Sprintf(`{"revision":%q,"temperature":3}`, cleared.Revision), fmt.Sprintf(`{"revision":%q,"bad":0}`, cleared.Revision)} {
		if w := patch(body); w.Code != 400 {
			t.Fatalf("invalid patch accepted: %s", body)
		}
	}
}

func TestSettingsRevisionCheckedInWriteTransaction(t *testing.T) {
	db, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	// Two adapters share storage but have no in-memory synchronization.
	a, b := NewServer(Config{Settings: db}), NewServer(Config{Settings: db})
	v, err := a.preferences.Read(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	results := make(chan int, 2)
	for i, s := range []*Server{a, b} {
		go func() {
			w := httptest.NewRecorder()
			s.updateSettings(w, httptest.NewRequest("PATCH", "/api/settings", strings.NewReader(fmt.Sprintf(`{"revision":%q,"max_tokens":%d}`, v.Revision, i+1))))
			results <- w.Code
		}()
	}
	x, y := <-results, <-results
	if !(x == 409 && y == 200 || x == 200 && y == 409) {
		t.Fatalf("want one writer, got %d, %d", x, y)
	}
}
