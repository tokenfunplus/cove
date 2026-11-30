package provider

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
)

func TestKeylessAuthenticationIsRestrictedToLoopback(t *testing.T) {
	for _, endpoint := range []string{"http://localhost:11434/v1", "http://127.0.0.1:1234/v1", "http://[::1]:1234/v1", "https://127.0.0.1/v1"} {
		if profile, err := NewProfile(ProfileInput{Kind: KindOpenAICompatible, Endpoint: endpoint, AuthMethod: AuthNone}); err != nil || profile.RuntimeLocation != "User local service" {
			t.Fatal("keyless loopback rejected", err)
		}
	}
	for _, endpoint := range []string{"https://api.openai.com/v1", "https://127.0.0.1.example/v1", "http://192.168.1.1:1234/v1"} {
		if _, err := NewProfile(ProfileInput{Kind: KindOpenAICompatible, Endpoint: endpoint, AuthMethod: AuthNone}); err == nil {
			t.Fatal("remote endpoint accepted keyless authentication")
		}
	}
	if _, err := NewProfile(ProfileInput{Kind: KindOpenAICompatible, Endpoint: "http://localhost:1234/v1", AuthMethod: " none ", Secret: "must-not-be-stored"}); !errors.Is(err, ErrInvalidAuth) {
		t.Fatal("keyless profile accepted a secret", err)
	}
}

func TestCloudPresetsValidateAndStreamAtTheirExpectedRoutes(t *testing.T) {
	for _, p := range presets {
		if p.AuthMethod == AuthNone {
			continue
		}
		t.Run(p.ID, func(t *testing.T) {
			profile, err := NewProfile(ProfileInput{Kind: KindOpenAICompatible, Endpoint: p.Endpoint, AuthMethod: AuthBearer, Model: "fixture-model"})
			if err != nil {
				t.Fatal(err)
			}
			if len(p.Models) > 0 {
				profile.Model = p.Models[0]
			}
			posts := 0
			adapter := NewHTTPAdapter(&http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
				if request.Header.Get("Authorization") != "Bearer fixture-key" || !strings.HasPrefix(request.URL.String(), p.Endpoint+"/") {
					t.Fatal("preset used the wrong authentication or API base")
				}
				body := `{"data":[{"id":"fixture-model"}]}`
				contentType := "application/json"
				if request.Method == http.MethodPost {
					posts++
					if request.URL.String() != p.Endpoint+"/chat/completions" {
						t.Fatal("incorrect chat route")
					}
					var payload map[string]any
					if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
						t.Fatal(err)
					}
					field, absent := "max_tokens", "max_completion_tokens"
					if p.ID == "openai" {
						field, absent = absent, field
					}
					if payload[field] == nil || payload[absent] != nil {
						t.Fatal("incorrect completion token parameter")
					}
					body = `{}`
					if payload["stream"] == true {
						contentType, body = "text/event-stream", "data: {\"choices\":[{\"delta\":{\"content\":\"reply\"}}]}\n\ndata: [DONE]\n\n"
					}
				}
				return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{contentType}}, Body: io.NopCloser(strings.NewReader(body))}, nil
			})})
			secret := credentials.Secret{Value: "fixture-key"}
			if _, err := adapter.Validate(context.Background(), ValidateInput{Profile: profile, Secret: secret}); err != nil {
				t.Fatal(err)
			}
			limit := 32
			stream, err := adapter.Stream(context.Background(), CompletionInput{Profile: profile, Secret: secret, Messages: []ProviderMessage{{Role: "user", Content: "Synthetic input"}}, GenerationParameters: GenerationParameters{MaxTokens: &limit}})
			if err != nil {
				t.Fatal(err)
			}
			defer stream.Close()
			var reply strings.Builder
			for {
				event, err := stream.Recv(context.Background())
				if err == io.EOF {
					break
				}
				if err != nil {
					t.Fatal(err)
				}
				reply.WriteString(event.Delta)
			}
			if reply.String() != "reply" || posts != 2 {
				t.Fatal("preset did not validate and stream")
			}
		})
	}
}

func TestMiniMaxCatalogNeverAuthenticatesAnInvalidKeyByItself(t *testing.T) {
	profile, _ := NewProfile(ProfileInput{Kind: KindOpenAICompatible, Endpoint: "https://api.minimax.cn/v1", AuthMethod: AuthBearer})
	calls := 0
	adapter := NewHTTPAdapter(&http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		calls++
		if request.Method != http.MethodPost || request.URL.Path != "/v1/chat/completions" {
			t.Fatal("MiniMax validation did not use an authenticated chat probe")
		}
		return &http.Response{StatusCode: http.StatusUnauthorized, Body: io.NopCloser(strings.NewReader("{}"))}, nil
	})})
	if _, err := adapter.Validate(context.Background(), ValidateInput{Profile: profile, Secret: credentials.Secret{Value: "rejected-fixture-key"}}); !errors.Is(err, ErrAuthenticationFailed) || calls != 1 {
		t.Fatal("publisher-listed models incorrectly established authentication", err)
	}
}

func TestOpenRouterChecksTheKeyBeforeItsPublicCatalog(t *testing.T) {
	profile, _ := NewProfile(ProfileInput{Kind: KindOpenAICompatible, Endpoint: "https://openrouter.ai/api/v1", AuthMethod: AuthBearer})
	calls := 0
	adapter := NewHTTPAdapter(&http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		calls++
		if request.Method != http.MethodGet || request.URL.Path != "/api/v1/key" || request.Header.Get("Authorization") != "Bearer rejected-fixture-key" {
			t.Fatal("key validation was replaced by public catalog access")
		}
		return &http.Response{StatusCode: 401, Body: io.NopCloser(strings.NewReader("{}"))}, nil
	})})
	if _, err := adapter.Validate(context.Background(), ValidateInput{Profile: profile, Secret: credentials.Secret{Value: "rejected-fixture-key"}}); !errors.Is(err, ErrAuthenticationFailed) || calls != 1 {
		t.Fatal("OpenRouter accepted an invalid key", err)
	}
}

func TestTrustedRouterChecksTheKeyBeforeItsPublicCatalog(t *testing.T) {
	profile, _ := NewProfile(ProfileInput{Kind: KindOpenAICompatible, Endpoint: "https://api.trustedrouter.com/v1", AuthMethod: AuthBearer})
	calls := 0
	adapter := NewHTTPAdapter(&http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		calls++
		if request.Method != http.MethodGet || request.URL.Path != "/v1/key" || request.Header.Get("Authorization") != "Bearer rejected-fixture-key" {
			t.Fatal("key validation was replaced by public catalog access")
		}
		return &http.Response{StatusCode: http.StatusUnauthorized, Body: io.NopCloser(strings.NewReader("{}"))}, nil
	})})
	if _, err := adapter.Validate(context.Background(), ValidateInput{Profile: profile, Secret: credentials.Secret{Value: "rejected-fixture-key"}}); !errors.Is(err, ErrAuthenticationFailed) || calls != 1 {
		t.Fatal("TrustedRouter Validate accepted an invalid key", err)
	}
	if _, err := adapter.ListModelMetadata(context.Background(), profile, credentials.Secret{Value: "rejected-fixture-key"}); !errors.Is(err, ErrAuthenticationFailed) || calls != 2 {
		t.Fatal("TrustedRouter ListModelMetadata bypassed key authentication", err)
	}
}

func TestTrustedRouterCatalogDecodesLargeResponsesAndFiltersNonChatModels(t *testing.T) {
	profile, err := NewProfile(ProfileInput{Kind: KindOpenAICompatible, Endpoint: "https://api.trustedrouter.com/v1", AuthMethod: AuthBearer})
	if err != nil {
		t.Fatal(err)
	}
	padding := strings.Repeat("x", 1600)
	entries := make([]map[string]any, 0, 750)
	entries = append(entries,
		map[string]any{
			"id":                   "trustedrouter/zdr",
			"name":                 "TrustedRouter ZDR",
			"context_length":       1048576,
			"pricing":              map[string]string{"prompt": "0.00000003165", "completion": "0.0000001266"},
			"architecture":         map[string]any{"input_modalities": []string{"text", "image"}, "output_modalities": []string{"text"}},
			"supported_parameters": []string{"tools", "structured_outputs", "response_format"},
			"trustedrouter":        map[string]any{"supports_chat": true},
		},
		map[string]any{
			"id":            "z-ai/glm-5.3-flash",
			"name":          "GLM 5.3 Flash",
			"trustedrouter": map[string]any{"supports_chat": true},
		},
		map[string]any{
			"id":            "fixture/unspecified-supports-chat",
			"trustedrouter": map[string]any{},
		},
		map[string]any{
			"id": "fixture/missing-trustedrouter-metadata",
		},
		map[string]any{
			"id":            "voyage/rerank-3-lite",
			"name":          "rerank-3-lite",
			"trustedrouter": map[string]any{"supports_chat": false},
		},
	)
	for i := 0; i < 700; i++ {
		entries = append(entries, map[string]any{
			"id":            fmt.Sprintf("fixture/chat-model-%d", i),
			"description":   padding,
			"trustedrouter": map[string]any{"supports_chat": true},
		})
	}
	largeBody, err := json.Marshal(map[string]any{"data": entries})
	if err != nil {
		t.Fatal(err)
	}
	if len(largeBody) <= maxValidationJSONBytes {
		t.Fatalf("expected catalog fixture larger than 1 MiB, got %d bytes", len(largeBody))
	}
	keyCalls := 0
	adapter := NewHTTPAdapter(&http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		switch request.URL.Path {
		case "/v1/key":
			keyCalls++
			return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"data":{}}`))}, nil
		case "/v1/models":
			return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(string(largeBody)))}, nil
		default:
			t.Fatalf("unexpected request path %s", request.URL.Path)
			return nil, nil
		}
	})})
	result, err := adapter.Validate(context.Background(), ValidateInput{Profile: profile, Secret: credentials.Secret{Value: "fixture-key"}})
	if err != nil {
		t.Fatal(err)
	}
	if keyCalls != 1 {
		t.Fatalf("Validate called /v1/key %d times, want 1", keyCalls)
	}
	if len(result.Models) != 704 {
		t.Fatalf("listed %d models, want 704 chat models", len(result.Models))
	}
	if result.Models[0] != "trustedrouter/zdr" {
		t.Fatalf("first model = %q, want trustedrouter/zdr", result.Models[0])
	}
	for _, retained := range []string{"z-ai/glm-5.3-flash", "fixture/unspecified-supports-chat", "fixture/missing-trustedrouter-metadata"} {
		if !containsModel(result.Models, retained) {
			t.Fatalf("expected %q to be retained", retained)
		}
	}
	if containsModel(result.Models, "voyage/rerank-3-lite") {
		t.Fatal("non-chat model was not filtered out")
	}
	if glm := result.ModelMetadata[1]; glm.ID != "z-ai/glm-5.3-flash" || glm.PrivacyMode != PrivacyModeIncognito || glm.Verifiable {
		t.Fatalf("TrustedRouter model received NearAI TEE classification = %#v", glm)
	}
	meta := result.ModelMetadata[0]
	if meta.ContextLength == nil || *meta.ContextLength != 1048576 ||
		meta.InputPricePerMillion == nil || math.Abs(*meta.InputPricePerMillion-0.03165) > 1e-9 ||
		meta.OutputPricePerMillion == nil || math.Abs(*meta.OutputPricePerMillion-0.1266) > 1e-9 ||
		!reflect.DeepEqual(meta.Capabilities, []string{"text_input", "image_input", "tools", "structured_outputs", "json_mode"}) ||
		meta.Verifiable {
		t.Fatalf("unexpected TrustedRouter metadata = %#v", meta)
	}

	oversized := `{"data":[{"id":"a","description":"` + strings.Repeat("x", maxModelCatalogBytes) + `"}]}`
	oversizedAdapter := NewHTTPAdapter(&http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		if request.URL.Path == "/v1/key" {
			return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"data":{}}`))}, nil
		}
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(oversized))}, nil
	})})
	if _, err := oversizedAdapter.ListModelMetadata(context.Background(), profile, credentials.Secret{Value: "fixture-key"}); !errors.Is(err, ErrProtocol) {
		t.Fatalf("oversized catalog error = %v, want %v", err, ErrProtocol)
	}
}

func TestMiniMaxValidationChecksApplicationStatus(t *testing.T) {
	for _, test := range []struct {
		name string
		body string
		want error
	}{
		{"openai response", `{"choices":[{"message":{"content":"ok"}}]}`, nil},
		{"success", `{"base_resp":{"status_code":0}}`, nil},
		{"unauthorized", `{"base_resp":{"status_code":1004,"status_msg":"rejected fixture"}}`, ErrAuthenticationFailed},
		{"invalid key", `{"base_resp":{"status_code":2049}}`, ErrAuthenticationFailed},
		{"other failure", `{"base_resp":{"status_code":1008}}`, ErrProtocol},
		{"malformed", `not json`, ErrProtocol},
		{"oversized", `{"padding":"` + strings.Repeat("x", 1<<20) + `","base_resp":{"status_code":1004}}`, ErrProtocol},
	} {
		t.Run(test.name, func(t *testing.T) {
			adapter := NewHTTPAdapter(&http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(test.body))}, nil
			})})
			// Both initial catalog testing and selected-model validation must reject application errors.
			for _, model := range []string{"", "MiniMax-M3.1-Flash"} {
				profile, err := NewProfile(ProfileInput{Kind: KindOpenAICompatible, Endpoint: "https://api.minimax.cn/v1", AuthMethod: AuthBearer, Model: model})
				if err != nil {
					t.Fatal(err)
				}
				_, err = adapter.Validate(context.Background(), ValidateInput{Profile: profile, Secret: credentials.Secret{Value: "fixture-key"}})
				if !errors.Is(err, test.want) {
					t.Fatalf("model %q validation = %v, want %v", model, err, test.want)
				}
				if err != nil && strings.Contains(err.Error(), "rejected fixture") {
					t.Fatal("validation exposed the upstream message")
				}
			}
		})
	}
}

func TestPresetMatchingNormalizesOriginsAndPreservesAPIPaths(t *testing.T) {
	for _, test := range []struct{ endpoint, want string }{
		{"https://api.openai.com:443/v1", "openai"},
		{"https://API.OPENAI.COM:443/v1///", "openai"},
		{"https://api.openai.com/", "openai"},
		{"https://openrouter.ai:443/api/v1", "openrouter"},
		{"https://api.minimax.cn:443/v1", "minimax"},
		{"https://api.trustedrouter.com:443/v1", "trustedrouter"},
		{"https://API.TRUSTEDROUTER.COM/v1/", "trustedrouter"},
		{"https://api.trustedrouter.com/", "trustedrouter"},
		{"https://api.trustedrouter.com/proxy/v1", ""},
		{"http://127.0.0.1:11434/v1/", "ollama"},
		{"http://127.0.0.1:1234", "lmstudio"},
		{"https://api.openai.com:8443/v1", ""},
		{"https://api.openai.com/proxy/v1", ""},
		{"https://api.openai.com/v2", ""},
		{"https://api.openai.com/V1", ""},
		{"https://api.openai.com/v1?route=custom", ""},
		{"https://api.openai.com/v1#custom", ""},
		{"https://user@api.openai.com/v1", ""},
		{"https://api.openai.com.example/v1", ""},
		{"not a URL", ""},
	} {
		t.Run(test.endpoint, func(t *testing.T) {
			p, ok := presetFor(Profile{Kind: KindOpenAICompatible, Endpoint: test.endpoint})
			if p.ID != test.want || ok != (test.want != "") {
				t.Fatalf("preset = %q, %v; want %q", p.ID, ok, test.want)
			}
		})
	}
}

func TestOpenAIExplicitDefaultPortUsesCompletionTokenLimits(t *testing.T) {
	profile, err := NewProfile(ProfileInput{Kind: KindOpenAICompatible, Endpoint: "https://api.openai.com:443/v1", AuthMethod: AuthBearer, Model: "fixture-model"})
	if err != nil {
		t.Fatal(err)
	}
	posts := 0
	adapter := NewHTTPAdapter(&http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		posts++
		var payload map[string]any
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			t.Fatal(err)
		}
		if payload["max_completion_tokens"] == nil || payload["max_tokens"] != nil {
			t.Error("explicit default port changed the OpenAI token parameter")
		}
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader("data: [DONE]\n\n"))}, nil
	})})
	secret := credentials.Secret{Value: "fixture-key"}
	if err := adapter.ValidateChat(context.Background(), profile, secret); err != nil {
		t.Fatal(err)
	}
	limit := 32
	stream, err := adapter.Stream(context.Background(), CompletionInput{Profile: profile, Secret: secret, GenerationParameters: GenerationParameters{MaxTokens: &limit}})
	if err != nil {
		t.Fatal(err)
	}
	stream.Close()
	if posts != 2 {
		t.Fatal("validation and streaming were not both exercised")
	}
}
