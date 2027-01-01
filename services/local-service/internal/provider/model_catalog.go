package provider

import (
	"encoding/json"
	"math"
	"strconv"
	"strings"
)

type catalogModel struct {
	ID                  string          `json:"id"`
	Name                string          `json:"name"`
	Type                string          `json:"type"`
	OwnedBy             string          `json:"owned_by"`
	Description         string          `json:"description"`
	IsReady             *bool           `json:"is_ready"`
	PrivacyMode         string          `json:"privacy_mode"`
	Verifiable          *bool           `json:"verifiable"`
	Provider            string          `json:"provider"`
	ProviderType        string          `json:"provider_type"`
	ContextLength       json.RawMessage `json:"context_length"`
	MaxOutputLength     json.RawMessage `json:"max_output_length"`
	InputModalities     []string        `json:"input_modalities"`
	OutputModalities    []string        `json:"output_modalities"`
	SupportedFeatures   []string        `json:"supported_features"`
	SupportedParameters []string        `json:"supported_parameters"`
	Architecture        struct {
		InputModalities  []string `json:"input_modalities"`
		OutputModalities []string `json:"output_modalities"`
		InputCamel       []string `json:"inputModalities"`
		OutputCamel      []string `json:"outputModalities"`
	} `json:"architecture"`
	TopProvider struct {
		ContextLength       json.RawMessage `json:"context_length"`
		MaxCompletionTokens json.RawMessage `json:"max_completion_tokens"`
	} `json:"top_provider"`
	Pricing struct {
		Prompt        json.RawMessage `json:"prompt"`
		Completion    json.RawMessage `json:"completion"`
		PromptMax     json.RawMessage `json:"prompt_max"`
		CompletionMax json.RawMessage `json:"completion_max"`
		Input         json.RawMessage `json:"input"`
		Output        json.RawMessage `json:"output"`
	} `json:"pricing"`
	TrustedRouter json.RawMessage `json:"trustedrouter"`
}

type trustedRouterModel struct {
	SupportsChat  *bool           `json:"supports_chat"`
	RouteKind     string          `json:"route_kind"`
	PromptMax     json.RawMessage `json:"prompt_price_max_microdollars_per_million_tokens"`
	CompletionMax json.RawMessage `json:"completion_price_max_microdollars_per_million_tokens"`
}

func catalogNumber(raw json.RawMessage) *float64 {
	var value any
	if len(raw) == 0 || json.Unmarshal(raw, &value) != nil {
		return nil
	}
	var result float64
	switch number := value.(type) {
	case float64:
		result = number
	case string:
		parsed, err := strconv.ParseFloat(number, 64)
		if err != nil {
			return nil
		}
		result = parsed
	default:
		return nil
	}
	if math.IsNaN(result) || math.IsInf(result, 0) || result < 0 {
		return nil
	}
	return &result
}

func catalogTokens(values ...json.RawMessage) *int64 {
	for _, raw := range values {
		if value := catalogNumber(raw); value != nil && *value >= 1 && *value <= 1_000_000_000 && math.Trunc(*value) == *value {
			count := int64(*value)
			return &count
		}
	}
	return nil
}

func catalogPrice(perToken, perMillion json.RawMessage, nearAI bool) *float64 {
	value := catalogNumber(perToken)
	if value != nil {
		converted := *value * 1_000_000
		value = &converted
	} else if nearAI {
		value = catalogNumber(perMillion)
	}
	if value != nil && *value <= 1_000_000_000 {
		return value
	}
	return nil
}

func applyTrustedRouterPricing(metadata *ModelMetadata, model catalogModel, details trustedRouterModel) {
	// Routing aliases advertise their cheapest route as the headline rate.
	// The price filter and Debate budget estimates need an upper bound.
	alias := details.RouteKind != "" && details.RouteKind != "model" ||
		details.RouteKind == "" && strings.HasPrefix(model.ID, "trustedrouter/")
	metadata.InputPricePerMillion = trustedRouterUpperPrice(metadata.InputPricePerMillion, model.Pricing.PromptMax, details.PromptMax, alias)
	metadata.OutputPricePerMillion = trustedRouterUpperPrice(metadata.OutputPricePerMillion, model.Pricing.CompletionMax, details.CompletionMax, alias)
}

func hasCatalogValue(raw json.RawMessage) bool {
	return len(raw) != 0 && string(raw) != "null"
}

func trustedRouterUpperPrice(headline *float64, perToken, microdollarsPerMillion json.RawMessage, requireBound bool) *float64 {
	if !requireBound && !hasCatalogValue(perToken) && !hasCatalogValue(microdollarsPerMillion) {
		return headline
	}
	upper := catalogPrice(perToken, nil, false)
	// The extended metadata also supplies the ceiling for flat-price pools,
	// including the free pool, where the short pricing object omits maxima.
	if micro := catalogNumber(microdollarsPerMillion); micro != nil && math.Trunc(*micro) == *micro && *micro <= 1e15 {
		dollars := *micro / 1_000_000
		if upper == nil || dollars > *upper {
			upper = &dollars
		}
	}
	// The two wire units can round an equal price one float apart.
	if upper != nil && headline != nil && math.Nextafter(*upper, math.Inf(1)) < *headline {
		return nil
	}
	return upper
}

func enrichModelMetadata(metadata ModelMetadata, model catalogModel, nearAI bool) ModelMetadata {
	metadata.Name = boundedCatalogText(model.Name, 240)
	metadata.Owner = boundedCatalogText(model.OwnedBy, 120)
	metadata.Description = boundedCatalogText(model.Description, 2000)
	metadata.ContextLength = catalogTokens(model.ContextLength, model.TopProvider.ContextLength)
	metadata.MaxOutputTokens = catalogTokens(model.MaxOutputLength, model.TopProvider.MaxCompletionTokens)
	metadata.InputPricePerMillion = catalogPrice(model.Pricing.Prompt, model.Pricing.Input, nearAI)
	metadata.OutputPricePerMillion = catalogPrice(model.Pricing.Completion, model.Pricing.Output, nearAI)
	seen := make(map[string]bool)
	add := func(value string) {
		if !seen[value] {
			metadata.Capabilities = append(metadata.Capabilities, value)
			seen[value] = true
		}
	}
	for _, modality := range append(append(model.InputModalities, model.Architecture.InputModalities...), model.Architecture.InputCamel...) {
		switch modality {
		case "text", "image", "audio", "video":
			add(modality + "_input")
		}
	}
	for _, modality := range append(append(model.OutputModalities, model.Architecture.OutputModalities...), model.Architecture.OutputCamel...) {
		switch modality {
		case "image", "audio", "video":
			add(modality + "_output")
		}
	}
	for _, feature := range append(model.SupportedFeatures, model.SupportedParameters...) {
		switch feature {
		case "tools", "tool_choice":
			add("tools")
		case "structured_outputs":
			add("structured_outputs")
		case "json_mode", "response_format":
			add("json_mode")
		case "reasoning", "include_reasoning":
			add("reasoning")
		}
	}
	return metadata
}

func boundedCatalogText(value string, limit int) string {
	runes := []rune(strings.TrimSpace(value))
	if len(runes) > limit {
		runes = runes[:limit]
	}
	return string(runes)
}
