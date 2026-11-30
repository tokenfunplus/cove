package providerconfig

import (
	"context"
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

func TestTrustedRouterDiscoveryRejectsRevokedKeyBeforePublicCatalog(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	t.Setenv("COVE_DATA_DIR", root)
	store, err := persistence.OpenSQLite(filepath.Join(root, "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	secrets := credentials.NewMemoryStore()

	keyRevoked := false
	modelsFetchedAfterRevoke := false
	client := &http.Client{Transport: credentialRoundTripFunc(func(request *http.Request) (*http.Response, error) {
		switch request.URL.String() {
		case "https://api.trustedrouter.com/v1/key":
			if keyRevoked || request.Header.Get("Authorization") != "Bearer working-fixture-key" {
				return &http.Response{StatusCode: http.StatusUnauthorized, Body: io.NopCloser(strings.NewReader("{}"))}, nil
			}
			return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"data":{}}`))}, nil
		case "https://api.trustedrouter.com/v1/models":
			if keyRevoked {
				modelsFetchedAfterRevoke = true
			}
			return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"data":[{"id":"trustedrouter/zdr","trustedrouter":{"supports_chat":true}}]}`))}, nil
		case "https://api.trustedrouter.com/v1/chat/completions":
			return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"content":"ok"}}]}`))}, nil
		default:
			t.Fatalf("unexpected TrustedRouter request %s", request.URL.String())
			return nil, nil
		}
	})}

	service := NewService(store, secrets, client)
	profile, err := service.Configure(ctx, ProfileInput{
		Kind:       provider.KindOpenAICompatible,
		Name:       "TrustedRouter fixture",
		Endpoint:   "https://api.trustedrouter.com/v1",
		AuthMethod: provider.AuthBearer,
		Model:      "trustedrouter/zdr",
		Secret:     "working-fixture-key",
	})
	if err != nil {
		t.Fatal(err)
	}

	keyRevoked = true
	if _, err := service.Discover(ctx, ProfileInput{ID: profile.ID}); !errors.Is(err, provider.ErrAuthenticationFailed) {
		t.Fatalf("Discover with revoked key = %v, want %v", err, provider.ErrAuthenticationFailed)
	}
	if modelsFetchedAfterRevoke {
		t.Fatal("Discover accessed the public TrustedRouter catalog after key rejection")
	}
}
