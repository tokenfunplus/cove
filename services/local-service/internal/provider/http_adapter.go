package provider

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
)

var (
	ErrAuthenticationFailed = errors.New("provider authentication failed")
	ErrProviderUnavailable  = errors.New("provider unavailable")
	ErrRateLimited          = errors.New("provider rate limited")
	ErrProtocol             = errors.New("provider protocol is invalid")
	ErrModelUnavailable     = errors.New("provider model is unavailable")
)

type ValidateInput struct {
	Profile Profile
	Secret  credentials.Secret
}

type ValidationResult struct {
	Models        []string        `json:"models"`
	ModelMetadata []ModelMetadata `json:"model_metadata,omitempty"`
}

// ModelMetadata combines normalized catalog details with Cove's transport
// classification. Advertised capabilities and brand identity are presentation
// data and do not authorize a different inference or verification path.
type ModelMetadata struct {
	Name                  string   `json:"name,omitempty"`
	Owner                 string   `json:"owner,omitempty"`
	Description           string   `json:"description,omitempty"`
	ContextLength         *int64   `json:"context_length,omitempty"`
	MaxOutputTokens       *int64   `json:"max_output_tokens,omitempty"`
	InputPricePerMillion  *float64 `json:"input_price_per_million,omitempty"`
	OutputPricePerMillion *float64 `json:"output_price_per_million,omitempty"`
	Capabilities          []string `json:"capabilities,omitempty"`
	ID                    string   `json:"id"`
	PrivacyMode           string   `json:"privacy_mode"`
	Verifiable            bool     `json:"verifiable"`
}

const (
	PrivacyModePrivateTEE = "private_tee"
	PrivacyModeIncognito  = "incognito"
	PrivacyModeChutes     = "chutes"
)

const (
	providerPreflightTimeout = 10 * time.Second
	maxValidationJSONBytes   = 1 << 20
	maxModelCatalogBytes     = 8 << 20
)

type HTTPAdapter struct {
	client      *http.Client
	localClient *http.Client
}

func NewHTTPAdapter(client *http.Client) *HTTPAdapter {
	if client == nil {
		client = http.DefaultClient
	}
	clientCopy := *client
	clientCopy.CheckRedirect = func(_ *http.Request, _ []*http.Request) error {
		return http.ErrUseLastResponse
	}
	adapter := &HTTPAdapter{client: &clientCopy, localClient: &clientCopy}
	transport := clientCopy.Transport
	if transport == nil {
		transport = http.DefaultTransport
	}
	if base, ok := transport.(*http.Transport); ok {
		direct := base.Clone()
		direct.Proxy = nil
		dialer := &net.Dialer{Timeout: 30 * time.Second, KeepAlive: 30 * time.Second}
		direct.DialContext = func(ctx context.Context, network, address string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(address)
			if err != nil {
				return nil, err
			}
			host = strings.TrimSuffix(host, ".")
			if strings.EqualFold(host, "localhost") {
				conn, err := dialer.DialContext(ctx, network, net.JoinHostPort("127.0.0.1", port))
				if err == nil {
					return conn, nil
				}
				return dialer.DialContext(ctx, network, net.JoinHostPort("::1", port))
			}
			ip := net.ParseIP(host)
			if ip == nil || !ip.IsLoopback() {
				return nil, ErrInsecureEndpoint
			}
			address = net.JoinHostPort(ip.String(), port)
			return dialer.DialContext(ctx, network, address)
		}
		localClient := clientCopy
		localClient.Transport = direct
		adapter.localClient = &localClient
	}
	return adapter
}

func (adapter *HTTPAdapter) do(request *http.Request) (*http.Response, error) {
	if isLoopbackHost(request.URL.Hostname()) {
		return adapter.localClient.Do(request)
	}
	return adapter.client.Do(request)
}

func (adapter *HTTPAdapter) Validate(ctx context.Context, input ValidateInput) (ValidationResult, error) {
	profile, err := NormalizeProfile(input.Profile)
	if err != nil {
		return ValidationResult{}, err
	}
	if profile.Kind == KindNearAIPreset {
		if err := adapter.validateNearAIKey(ctx, profile, input.Secret); err != nil {
			return ValidationResult{}, err
		}
	} else if p, ok := presetFor(profile); ok && (p.ID == "openrouter" || p.ID == "trustedrouter") {
		if err := adapter.validateKeyEndpoint(ctx, profile, input.Secret, http.MethodGet, "/key"); err != nil {
			return ValidationResult{}, err
		}
	}
	metadata, err := adapter.listModelMetadata(ctx, profile, input.Secret)
	if err != nil {
		return ValidationResult{}, err
	}
	models := modelIDs(metadata)
	if profile.Model == "" {
		if p, ok := presetFor(profile); ok && len(p.Models) > 0 {
			profile.Model = p.Models[0]
			if err := adapter.ValidateChat(ctx, profile, input.Secret); err != nil {
				return ValidationResult{}, err
			}
		}
		return ValidationResult{Models: models, ModelMetadata: metadata}, nil
	}
	if !containsModel(models, profile.Model) {
		return ValidationResult{}, ErrModelUnavailable
	}
	if err := adapter.ValidateChat(ctx, profile, input.Secret); err != nil {
		return ValidationResult{}, err
	}
	return ValidationResult{Models: models, ModelMetadata: metadata}, nil
}

func (adapter *HTTPAdapter) validateNearAIKey(ctx context.Context, profile Profile, secret credentials.Secret) error {
	return adapter.validateKeyEndpoint(ctx, profile, secret, http.MethodPost, "/check_api_key")
}

func (adapter *HTTPAdapter) validateKeyEndpoint(ctx context.Context, profile Profile, secret credentials.Secret, method, path string) error {
	ctx, cancel := context.WithTimeout(ctx, providerPreflightTimeout)
	defer cancel()
	// Public model catalogs can return successfully even for rejected keys. Use
	// the provider's authenticated, non-inference check before reporting a
	// verified connection.
	request, err := adapter.newRequest(ctx, method, profile, path, secret)
	if err != nil {
		return err
	}
	response, err := adapter.do(request)
	if err != nil {
		return fmt.Errorf("validate Provider key: %w", ErrProviderUnavailable)
	}
	defer response.Body.Close()
	return classifyStatus(response.StatusCode)
}

func (adapter *HTTPAdapter) Stream(ctx context.Context, input CompletionInput) (CompletionStream, error) {
	// Predictions do not record usage. Omit the optional field so a
	// compatibility rejection can never trigger a second request.
	return adapter.stream(ctx, input, !input.Speculative)
}

func (adapter *HTTPAdapter) stream(ctx context.Context, input CompletionInput, includeUsage bool) (CompletionStream, error) {
	profile, err := NormalizeProfile(input.Profile)
	if err != nil {
		return nil, err
	}
	payload := struct {
		ResponseFormat      *StructuredOutput   `json:"response_format,omitempty"`
		Model               string              `json:"model"`
		Messages            []completionMessage `json:"messages"`
		Temperature         *float64            `json:"temperature,omitempty"`
		TopP                *float64            `json:"top_p,omitempty"`
		MaxTokens           *int                `json:"max_tokens,omitempty"`
		MaxCompletionTokens *int                `json:"max_completion_tokens,omitempty"`
		Stream              bool                `json:"stream"`
		Tools               []Tool              `json:"tools,omitempty"`
		ChatTemplateKwargs  map[string]bool     `json:"chat_template_kwargs,omitempty"`
		ReasoningEffort     string              `json:"reasoning_effort,omitempty"`
		StreamOptions       *struct {
			IncludeUsage bool `json:"include_usage"`
		} `json:"stream_options,omitempty"`
	}{Model: profile.Model, Messages: completionMessages(input.Messages), Temperature: input.GenerationParameters.Temperature, TopP: input.GenerationParameters.TopP, MaxTokens: input.GenerationParameters.MaxTokens, Stream: true}
	if usesCompletionTokenLimit(profile) {
		payload.MaxCompletionTokens, payload.MaxTokens = payload.MaxTokens, nil
	}
	if input.Speculative {
		payload.ChatTemplateKwargs = predictionTemplateOptions(profile)
	}
	payload.ReasoningEffort = shortAnswerEffort(profile, input.GenerationParameters.MaxTokens)
	payload.Tools = input.Tools
	payload.ResponseFormat = input.StructuredOutput
	if includeUsage {
		payload.StreamOptions = &struct {
			IncludeUsage bool `json:"include_usage"`
		}{true}
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("encode provider completion: %w", ErrProtocol)
	}
	request, err := adapter.newRequest(ctx, http.MethodPost, profile, "/chat/completions", input.Secret)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Body = io.NopCloser(bytes.NewReader(body))
	request.ContentLength = int64(len(body))
	response, err := adapter.do(request)
	if err != nil {
		return nil, fmt.Errorf("open provider completion: %w", ErrProviderUnavailable)
	}
	if err := classifyStatus(response.StatusCode); err != nil {
		// Some compatible endpoints explicitly reject this optional field. Retry
		// only that pre-stream rejection, never an accepted or interrupted request.
		if includeUsage && (response.StatusCode == http.StatusBadRequest || response.StatusCode == http.StatusUnprocessableEntity) {
			data, _ := io.ReadAll(io.LimitReader(response.Body, 64<<10))
			_ = response.Body.Close()
			if rejectsUsageOption(data) {
				return adapter.stream(ctx, input, false)
			}
		}
		_ = response.Body.Close()
		return nil, err
	}
	return newSSECompletionStream(response.Body), nil
}

type completionMessage struct {
	ProviderMessage
	Content any `json:"content"`
}

func completionMessages(messages []ProviderMessage) []completionMessage {
	result := make([]completionMessage, 0, len(messages))
	for _, message := range messages {
		wire := completionMessage{ProviderMessage: message, Content: message.Content}
		if len(message.PNGImages) != 0 {
			type imageURL struct {
				URL string `json:"url"`
			}
			type part struct {
				Type     string    `json:"type"`
				Text     string    `json:"text,omitempty"`
				ImageURL *imageURL `json:"image_url,omitempty"`
			}
			var parts []part
			if message.Content != "" {
				parts = append(parts, part{Type: "text", Text: message.Content})
			}
			for _, encoded := range message.PNGImages {
				parts = append(parts, part{Type: "image_url", ImageURL: &imageURL{URL: "data:image/png;base64," + encoded}})
			}
			wire.Content = parts
		}
		result = append(result, wire)
	}
	return result
}

func rejectsUsageOption(data []byte) bool {
	var rejection struct {
		Error struct {
			Message string `json:"message"`
			Param   string `json:"param"`
			Code    string `json:"code"`
		} `json:"error"`
		Message string `json:"message"`
	}
	if json.Unmarshal(data, &rejection) != nil {
		return false
	}
	message := strings.ToLower(rejection.Error.Message + " " + rejection.Message)
	field := message + " " + strings.ToLower(rejection.Error.Param)
	if !strings.Contains(field, "stream_options") && !strings.Contains(field, "include_usage") {
		return false
	}
	reason := message + " " + strings.ToLower(rejection.Error.Code)
	for _, term := range []string{"unknown", "unsupported", "not supported", "unrecognized", "not permitted", "not allowed", "extra input", "extra_forbidden"} {
		if strings.Contains(reason, term) {
			return true
		}
	}
	return false
}

func (adapter *HTTPAdapter) ListModels(ctx context.Context, profile Profile, secret credentials.Secret) ([]string, error) {
	metadata, err := adapter.ListModelMetadata(ctx, profile, secret)
	if err != nil {
		return nil, err
	}
	return modelIDs(metadata), nil
}

func (adapter *HTTPAdapter) ListModelMetadata(ctx context.Context, profile Profile, secret credentials.Secret) ([]ModelMetadata, error) {
	profile, err := NormalizeProfile(profile)
	if err != nil {
		return nil, err
	}
	if p, ok := presetFor(profile); ok && p.ID == "trustedrouter" {
		if err := adapter.validateKeyEndpoint(ctx, profile, secret, http.MethodGet, "/key"); err != nil {
			return nil, err
		}
	}
	return adapter.listModelMetadata(ctx, profile, secret)
}

func (adapter *HTTPAdapter) listModelMetadata(ctx context.Context, profile Profile, secret credentials.Secret) ([]ModelMetadata, error) {
	p, _ := presetFor(profile)
	if len(p.Models) > 0 {
		if strings.TrimSpace(secret.Value) == "" {
			return nil, ErrAuthenticationFailed
		}
		models := make([]ModelMetadata, 0, len(p.Models))
		for _, id := range p.Models {
			models = append(models, ModelMetadata{ID: id, Name: id, Owner: p.Name, Description: "Publisher-listed model; availability is checked when testing or sending.", Capabilities: []string{"text_input"}, PrivacyMode: PrivacyModeIncognito})
		}
		return models, nil
	}
	ctx, cancel := context.WithTimeout(ctx, providerPreflightTimeout)
	defer cancel()
	request, err := adapter.newRequest(ctx, http.MethodGet, profile, "/models", secret)
	if err != nil {
		return nil, err
	}
	response, err := adapter.do(request)
	if err != nil {
		return nil, fmt.Errorf("list provider models: %w", ErrProviderUnavailable)
	}
	defer response.Body.Close()
	if err := classifyStatus(response.StatusCode); err != nil {
		return nil, err
	}
	var payload struct {
		Data []catalogModel `json:"data"`
	}
	if err := decodeBoundedJSONWithLimit(response.Body, maxModelCatalogBytes, &payload); err != nil {
		return nil, fmt.Errorf("decode provider models: %w", ErrProtocol)
	}
	models := make([]ModelMetadata, 0, len(payload.Data))
	isTrustedRouter := p.ID == "trustedrouter"
	for _, model := range payload.Data {
		if (model.IsReady != nil && !*model.IsReady) || strings.TrimSpace(model.ID) == "" {
			continue
		}
		// AI API lists image, video, speech and embedding models beside text models.
		if p.ID == "aiapi-network" && model.Type != "" && model.Type != "text" {
			continue
		}
		var details trustedRouterModel
		if isTrustedRouter && len(model.TrustedRouter) > 0 {
			if err := json.Unmarshal(model.TrustedRouter, &details); err != nil {
				return nil, fmt.Errorf("decode TrustedRouter model details: %w", ErrProtocol)
			}
			if details.SupportsChat != nil && !*details.SupportsChat {
				continue
			}
		}
		metadata := classifyModelMetadata(model.ID, model.OwnedBy, model.Description, model.Provider, model.ProviderType, model.PrivacyMode, model.Verifiable)
		if profile.Kind != KindNearAIPreset && metadata.PrivacyMode == PrivacyModePrivateTEE {
			metadata.PrivacyMode = PrivacyModeIncognito
			metadata.Verifiable = false
		}
		metadata = enrichModelMetadata(metadata, model, profile.Kind == KindNearAIPreset)
		if isTrustedRouter {
			applyTrustedRouterPricing(&metadata, model, details)
		}
		models = append(models, metadata)
	}
	return models, nil
}

func modelIDs(metadata []ModelMetadata) []string {
	models := make([]string, 0, len(metadata))
	for _, model := range metadata {
		models = append(models, model.ID)
	}
	return models
}

// classifyModelMetadata consumes provider model-directory metadata.
// Chutes stays a distinct catalog type with verifiable=false even when the
// upstream directory advertises TEE: the current SDK cannot verify that
// attestation format. Private TEE is enabled only for the SDK-supported
// allowlist. Unknown models, advertised verifiable flags, and TDX copy
// never default a model into Private TEE.
func classifyModelMetadata(id, ownedBy, description, providerName, providerType, advertisedPrivacyMode string, advertisedVerifiable *bool) ModelMetadata {
	if advertisedPrivacyMode == PrivacyModeChutes || looksLikeChutesModel(id, ownedBy, description, providerName, providerType) {
		return ModelMetadata{ID: id, PrivacyMode: PrivacyModeChutes, Verifiable: false}
	}
	if advertisedPrivacyMode == PrivacyModeIncognito {
		return ModelMetadata{ID: id, PrivacyMode: PrivacyModeIncognito, Verifiable: false}
	}
	if _, ok := verifiedModelIDs[id]; ok {
		return ModelMetadata{ID: id, PrivacyMode: PrivacyModePrivateTEE, Verifiable: true}
	}
	return ModelMetadata{ID: id, PrivacyMode: PrivacyModeIncognito, Verifiable: false}
}

func looksLikeChutesModel(id, ownedBy, description, providerName, providerType string) bool {
	haystack := strings.ToLower(strings.Join([]string{id, ownedBy, description, providerName, providerType}, " "))
	return strings.Contains(haystack, "chutes")
}

func (adapter *HTTPAdapter) ValidateChat(ctx context.Context, profile Profile, secret credentials.Secret) error {
	ctx, cancel := context.WithTimeout(ctx, providerPreflightTimeout)
	defer cancel()
	payload := struct {
		Model    string `json:"model"`
		Messages []struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		} `json:"messages"`
		MaxTokens           *int `json:"max_tokens,omitempty"`
		MaxCompletionTokens *int `json:"max_completion_tokens,omitempty"`
		Stream              bool `json:"stream"`
	}{
		Model: profile.Model,
		Messages: []struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		}{{Role: "user", Content: "Connection test"}},
		Stream: false,
	}
	limit := 1
	payload.MaxTokens = &limit
	if usesCompletionTokenLimit(profile) {
		payload.MaxCompletionTokens, payload.MaxTokens = &limit, nil
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("encode provider validation: %w", ErrProtocol)
	}
	request, err := adapter.newRequest(ctx, http.MethodPost, profile, "/chat/completions", secret)
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Body = io.NopCloser(strings.NewReader(string(body)))
	request.ContentLength = int64(len(body))
	response, err := adapter.do(request)
	if err != nil {
		return fmt.Errorf("validate provider chat: %w", ErrProviderUnavailable)
	}
	defer response.Body.Close()
	if err := classifyStatus(response.StatusCode); err != nil {
		return err
	}
	if p, ok := presetFor(profile); ok && p.ID == "minimax" {
		var result struct {
			BaseResp *struct {
				StatusCode int `json:"status_code"`
			} `json:"base_resp"`
		}
		if err := decodeBoundedJSON(response.Body, &result); err != nil {
			return fmt.Errorf("decode MiniMax validation: %w", ErrProtocol)
		}
		if result.BaseResp != nil {
			switch result.BaseResp.StatusCode {
			case 0:
			case 1004, 2049:
				return ErrAuthenticationFailed
			default:
				return ErrProtocol
			}
		}
	}
	return nil
}

func (adapter *HTTPAdapter) newRequest(ctx context.Context, method string, profile Profile, suffix string, secret credentials.Secret) (*http.Request, error) {
	profile, err := NormalizeProfile(profile)
	if err != nil {
		return nil, err
	}
	if profile.AuthMethod != AuthNone && strings.TrimSpace(secret.Value) == "" {
		return nil, ErrAuthenticationFailed
	}
	endpoint, err := url.Parse(profile.Endpoint)
	if err != nil {
		return nil, ErrInvalidEndpoint
	}
	path := strings.TrimRight(endpoint.Path, "/")
	if !strings.HasSuffix(path, "/v1") {
		path += "/v1"
	}
	endpoint.Path = path + suffix
	request, err := http.NewRequestWithContext(ctx, method, endpoint.String(), nil)
	if err != nil {
		return nil, ErrInvalidEndpoint
	}
	request.Header.Set("Accept", "application/json")
	switch profile.AuthMethod {
	case AuthNone:
	case AuthBearer:
		request.Header.Set("Authorization", "Bearer "+secret.Value)
	case AuthAPIKey:
		request.Header.Set("X-API-Key", secret.Value)
	default:
		return nil, ErrInvalidAuth
	}
	return request, nil
}

func classifyStatus(status int) error {
	switch {
	case status == http.StatusUnauthorized || status == http.StatusForbidden:
		return ErrAuthenticationFailed
	case status == http.StatusTooManyRequests:
		return ErrRateLimited
	case status >= http.StatusInternalServerError:
		return ErrProviderUnavailable
	case status < http.StatusOK || status >= http.StatusMultipleChoices:
		return ErrProtocol
	default:
		return nil
	}
}

func decodeBoundedJSON(reader io.Reader, target any) error {
	return decodeBoundedJSONWithLimit(reader, maxValidationJSONBytes, target)
}

func decodeBoundedJSONWithLimit(reader io.Reader, limit int64, target any) error {
	decoder := json.NewDecoder(io.LimitReader(reader, limit))
	return decoder.Decode(target)
}

func containsModel(models []string, wanted string) bool {
	for _, model := range models {
		if model == wanted {
			return true
		}
	}
	return false
}
