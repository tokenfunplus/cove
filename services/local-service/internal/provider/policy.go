package provider

import (
	"errors"
	"slices"
	"strings"
)

const qwen38ModelID = "Qwen/Qwen3.8-27B"

// These models have been verified against the current NearAI attestation
// endpoint. Keep this allowlist exact until the provider exposes the same
// classification in /v1/models; descriptions alone are not authoritative.
var verifiedModelIDs = map[string]struct{}{
	qwen38ModelID:        {},
	"z-ai/glm-5.3-flash": {},
}

// Overrides reserve the short draft budget for visible text. They do not
// determine prediction eligibility or grant verified transport.
var nearAIPredictionOptions = map[string]map[string]bool{
	qwen38ModelID: {"enable_thinking": false},
}

func predictionTemplateOptions(profile Profile) map[string]bool {
	options := nearAIPredictionOptions[profile.Model]
	if options == nil || profile.Kind != KindOpenAICompatible {
		return nil
	}
	endpoint, ok := normalizedPresetEndpoint(profile.Endpoint)
	if !ok || !strings.HasSuffix(endpoint.host, ".near.ai") {
		return nil
	}
	return options
}

// shortAnswerEffort turns thinking off for the AI API models known to accept
// "none" when the answer limit is small, such as a Debate turn. They think by
// default, and the thinking counts against the limit.
func shortAnswerEffort(profile Profile, maxTokens *int) string {
	if maxTokens == nil || *maxTokens > 2048 {
		return ""
	}
	if p, ok := presetFor(profile); !ok || p.ID != "aiapi-network" {
		return ""
	}
	switch profile.Model {
	case "deepseek-v4.1-flash", "glm-5.3-flash", "gpt-6.1-terra":
		return "none"
	}
	return ""
}

// Normalize advertised modalities and transport against the configured
// provider. A compatible endpoint cannot opt itself into verified inference.
type Capabilities struct {
	Images, Tools, VerifiedTransport, PrivateTEE bool
}

func VerifiedTransport(kind, mode string) bool {
	return kind == KindNearAIPreset && (mode == PrivacyModePrivateTEE || mode == PrivacyModeIncognito || mode == PrivacyModeChutes)
}

func (m ModelMetadata) ForProvider(kind string) Capabilities {
	images := slices.Contains(m.Capabilities, "image_input")
	if kind == KindOpenAICompatible && !slices.ContainsFunc(m.Capabilities, func(v string) bool { return strings.HasSuffix(v, "_input") }) {
		images = true
	}
	return Capabilities{
		Images:            images && (kind == KindLocal || kind == KindOpenAICompatible),
		Tools:             slices.Contains(m.Capabilities, "tools"),
		VerifiedTransport: VerifiedTransport(kind, m.PrivacyMode),
		PrivateTEE:        kind == KindNearAIPreset && m.PrivacyMode == PrivacyModePrivateTEE && m.Verifiable,
	}
}

func EffectiveMaxTokens(kind string, requested *int, localLimit int) *int {
	if kind == KindLocal && (requested == nil || *requested > localLimit) {
		return &localLimit
	}
	return requested
}

// StreamErrorCode maps transport failures without exposing upstream response bodies.
func StreamErrorCode(err error) string {
	switch {
	case errors.Is(err, ErrAuthenticationFailed):
		return "authentication_failed"
	case errors.Is(err, ErrRateLimited):
		return "rate_limited"
	case errors.Is(err, ErrProviderUnavailable):
		return "provider_unavailable"
	case errors.Is(err, ErrProtocol):
		return "protocol_error"
	default:
		return "provider_error"
	}
}
