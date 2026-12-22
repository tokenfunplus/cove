package provider

import (
	"fmt"
	"testing"
)

func TestCapabilitiesRequireConfiguredKind(t *testing.T) {
	m := ModelMetadata{PrivacyMode: PrivacyModePrivateTEE, Verifiable: true, Capabilities: []string{"tools"}}
	if v := m.ForProvider(KindOpenAICompatible); v.VerifiedTransport || v.PrivateTEE || !v.Tools || !v.Images {
		t.Fatal(v)
	}
	if v := m.ForProvider(KindNearAIPreset); !v.VerifiedTransport || !v.PrivateTEE || v.Images {
		t.Fatal(v)
	}
	m.Capabilities = []string{"text_input"}
	if m.ForProvider(KindOpenAICompatible).Images || m.ForProvider(KindLocal).Images {
		t.Fatal("unexpected image support")
	}
	n := 200
	if *EffectiveMaxTokens(KindLocal, &n, 100) != 100 || n != 200 {
		t.Fatal("invalid token clamp")
	}
	if StreamErrorCode(fmt.Errorf("upstream: %w", ErrRateLimited)) != "rate_limited" {
		t.Fatal("unmapped error")
	}
}
