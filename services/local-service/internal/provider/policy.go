package provider

import (
	"errors"
	"slices"
	"strings"
)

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
