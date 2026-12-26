package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/providerconfig"
)

func TestExpiredLaunchDiscardsOnlyTheUnusedBrowserSession(t *testing.T) {
	for _, intent := range []string{"extension-handoff", "review-app"} {
		t.Run(intent, func(t *testing.T) {
			values := []string{"existing", "existing-proof", "unused", "unused-proof"}
			security := localsecurity.New(nil, func() (string, error) {
				value := values[0]
				values = values[1:]
				return value, nil
			})
			security.RegisterLaunchToken("initial")
			if _, err := security.ConsumeLaunchToken("initial"); err != nil {
				t.Fatal(err)
			}
			server := NewServer(Config{Security: security, LaunchToken: "fixture"})
			request := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:47123/launch?token=fixture&intent="+intent, nil)
			response := httptest.NewRecorder()
			server.Handler().ServeHTTP(response, request)
			if response.Code != http.StatusGone || response.Header().Get("Location") != "" {
				t.Fatal("expired launch should return 410 without a redirect")
			}
			if _, err := security.Session("unused"); !errors.Is(err, localsecurity.ErrInvalidSession) {
				t.Fatal("failed launch retained an unused session")
			}
			if _, err := security.Session("existing"); err != nil {
				t.Fatal("failed launch affected an existing session")
			}
			if _, err := security.ConsumeLaunchToken("fixture"); !errors.Is(err, localsecurity.ErrInvalidLaunchToken) {
				t.Fatal("failed launch must still consume its credential")
			}
		})
	}
}

func TestLauncherStatusRequiresControlAuthorization(t *testing.T) {
	server := NewServer(Config{LaunchToken: "launch-token", ControlToken: "fixture-control"})
	token, _ := launchBrowserSession(t, server)
	for _, browserToken := range []string{"", token} {
		request := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:47123/internal/control/status", nil)
		request.Header.Set("X-Cove-Session-Token", browserToken)
		response := httptest.NewRecorder()
		server.Handler().ServeHTTP(response, request)
		if response.Code != http.StatusUnauthorized {
			t.Fatalf("status = %d, want unauthorized", response.Code)
		}
	}
	request := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:47123/internal/control/status", nil)
	request.Header.Set("X-Cove-Control-Token", "fixture-control")
	response := httptest.NewRecorder()
	server.Handler().ServeHTTP(response, request)
	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("missing setup service status = %d, want unavailable", response.Code)
	}
}

func TestLauncherStatusTracksSavedProviderCredentialsWithoutReadingSecrets(t *testing.T) {
	store, err := persistence.OpenSQLite(filepath.Join(t.TempDir(), "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	secrets := statusOnlySecrets{credentials.NewMemoryStore()}
	setup := providerconfig.NewService(store, secrets, nil)
	server := NewServer(Config{ControlToken: "fixture-control", ProviderSetup: setup})
	assertSetupRequired := func(want bool) {
		t.Helper()
		request := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:47123/internal/control/status", nil)
		request.Header.Set("X-Cove-Control-Token", "fixture-control")
		response := httptest.NewRecorder()
		server.Handler().ServeHTTP(response, request)
		var status map[string]bool
		if response.Code != http.StatusOK || json.Unmarshal(response.Body.Bytes(), &status) != nil {
			t.Fatalf("status response = %d", response.Code)
		}
		if len(status) != 1 || status["provider_setup_required"] != want {
			t.Fatalf("status = %#v, want only provider_setup_required=%t", status, want)
		}
		if response.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("status must not be cached")
		}
	}
	assertSetupRequired(true)
	profile := persistence.ProviderProfile{
		ID: "fixture", Kind: "openai_compatible", Name: "Fixture", Endpoint: "https://provider.example.test",
		AuthMethod: "bearer", CredentialRef: "fixture-credential",
	}
	if err := store.UpsertProviderProfile(context.Background(), profile); err != nil {
		t.Fatal(err)
	}
	assertSetupRequired(true)
	if err := secrets.ReplaceAfterValidation(context.Background(), profile.CredentialRef, 0, credentials.Secret{Value: "fixture-secret"}); err != nil {
		t.Fatal(err)
	}
	assertSetupRequired(false)
	if err := secrets.Delete(context.Background(), profile.CredentialRef); err != nil {
		t.Fatal(err)
	}
	assertSetupRequired(true)
}

type statusOnlySecrets struct{ *credentials.MemoryStore }

func (statusOnlySecrets) Get(context.Context, string) (credentials.Secret, error) {
	panic("Launcher status must check credential existence without reading the secret")
}

func TestProviderSetupIntentSurvivesOneTimeLaunchRedirect(t *testing.T) {
	server := NewServer(Config{LaunchToken: "fixture-launch"})
	request := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:47123/launch?token=fixture-launch&intent=provider-setup", nil)
	response := httptest.NewRecorder()
	server.Handler().ServeHTTP(response, request)
	location, err := response.Result().Location()
	if err != nil || response.Code != http.StatusSeeOther {
		t.Fatal("Provider setup launch did not redirect")
	}
	fragment, err := url.ParseQuery(location.Fragment)
	if err != nil || fragment.Get("intent") != "provider-setup" || fragment.Get("cove-session") == "" {
		t.Fatal("Provider setup intent or Browser Session was missing")
	}
}

func TestQuickPanelAndConversationLaunchDestinations(t *testing.T) {
	const conversationID = "04a701f7-9f3d-4325-b93b-5515ea52512b"
	for _, fixture := range []struct {
		name, query, surface, intent, conversation string
	}{
		{name: "panel", query: "intent=quick-panel", surface: "quick-panel"},
		{name: "conversation", query: "intent=conversation&conversation_id=" + conversationID, intent: "conversation", conversation: conversationID},
		{name: "invalid conversation", query: "intent=conversation&conversation_id=%2F%2Fexample.test"},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			server := NewServer(Config{LaunchToken: "fixture-launch"})
			request := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:47123/launch?token=fixture-launch&"+fixture.query, nil)
			response := httptest.NewRecorder()
			server.Handler().ServeHTTP(response, request)
			location, err := response.Result().Location()
			if err != nil || response.Code != http.StatusSeeOther || location.Path != "/" ||
				location.IsAbs() || location.Host != "" || location.Query().Get("surface") != fixture.surface {
				t.Fatal("Launcher did not redirect to the expected local surface")
			}
			fragment, err := url.ParseQuery(location.Fragment)
			if err != nil || fragment.Get("cove-session") == "" || fragment.Get("intent") != fixture.intent ||
				fragment.Get("conversation_id") != fixture.conversation {
				t.Fatal("Launcher did not issue the expected Browser Session and destination")
			}
		})
	}
}
