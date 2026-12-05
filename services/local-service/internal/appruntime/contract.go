package appruntime

import (
	"encoding/json"
	"errors"
	"math"
	"regexp"
	"slices"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/apprefs"
)

var actionName = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$`)
var inputName = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_]{0,63}$`)

type Action struct {
	Name        string      `json:"name"`
	Description string      `json:"description"`
	InputSchema InputSchema `json:"inputSchema"`
}
type InputSchema struct {
	Type                 string                   `json:"type"`
	Properties           map[string]InputProperty `json:"properties"`
	Required             []string                 `json:"required,omitempty"`
	AdditionalProperties bool                     `json:"additionalProperties,omitempty"`
}
type InputProperty struct {
	Type        string   `json:"type"`
	Description string   `json:"description,omitempty"`
	Enum        []any    `json:"enum,omitempty"`
	MinLength   *int     `json:"minLength,omitempty"`
	MaxLength   *int     `json:"maxLength,omitempty"`
	Minimum     *float64 `json:"minimum,omitempty"`
	Maximum     *float64 `json:"maximum,omitempty"`
}

func number(value any) (float64, bool) {
	switch value := value.(type) {
	case json.Number:
		n, err := value.Float64()
		return n, err == nil && !math.IsInf(n, 0) && !math.IsNaN(n)
	case float64:
		return value, !math.IsInf(value, 0) && !math.IsNaN(value)
	case int:
		return float64(value), true
	}
	return 0, false
}
func validateProperty(property InputProperty, value any) error {
	switch property.Type {
	case "string":
		text, ok := value.(string)
		if !ok {
			return errors.New("expected a string")
		}
		length := utf8.RuneCountInString(text)
		if property.MinLength != nil && length < *property.MinLength || property.MaxLength != nil && length > *property.MaxLength {
			return errors.New("text length is outside the allowed range")
		}
	case "boolean":
		if _, ok := value.(bool); !ok {
			return errors.New("expected a boolean")
		}
	case "number", "integer":
		n, ok := number(value)
		if !ok || property.Type == "integer" && math.Trunc(n) != n {
			return errors.New("expected a valid number")
		}
		if property.Minimum != nil && n < *property.Minimum || property.Maximum != nil && n > *property.Maximum {
			return errors.New("number is outside the allowed range")
		}
	default:
		return errors.New("unsupported input type")
	}
	if len(property.Enum) > 0 {
		matched := false
		for _, option := range property.Enum {
			if property.Type == "number" || property.Type == "integer" {
				a, ok := number(value)
				b, other := number(option)
				matched = matched || ok && other && a == b
			} else {
				a, _ := json.Marshal(value)
				b, _ := json.Marshal(option)
				matched = matched || string(a) == string(b)
			}
		}
		if !matched {
			return errors.New("choose a declared enum value")
		}
	}
	return nil
}

func ValidateAction(action Action) error {
	if !actionName.MatchString(action.Name) || len(action.Description) == 0 || len(action.Description) > 512 || action.InputSchema.Type != "object" || action.InputSchema.AdditionalProperties || len(action.InputSchema.Properties) > 16 {
		return errors.New("invalid action declaration; use a flat object inputSchema")
	}
	for name, p := range action.InputSchema.Properties {
		if !inputName.MatchString(name) || len(p.Description) > 512 || len(p.Enum) > 64 {
			return errors.New("invalid action property")
		}
		switch p.Type {
		case "string", "number", "integer", "boolean":
		default:
			return errors.New("only primitive action inputs are supported")
		}
		if p.MinLength != nil && *p.MinLength < 0 || p.MaxLength != nil && (*p.MaxLength < 0 || *p.MaxLength > 16384) || p.MinLength != nil && p.MaxLength != nil && *p.MinLength > *p.MaxLength || p.Minimum != nil && p.Maximum != nil && *p.Minimum > *p.Maximum {
			return errors.New("invalid action input bounds")
		}
		if p.Type != "string" && (p.MinLength != nil || p.MaxLength != nil) || p.Type != "number" && p.Type != "integer" && (p.Minimum != nil || p.Maximum != nil) {
			return errors.New("bounds do not match the action input type")
		}
		withoutEnum := p
		withoutEnum.Enum = nil
		for _, value := range p.Enum {
			if err := validateProperty(withoutEnum, value); err != nil {
				return err
			}
		}
	}
	seen := map[string]bool{}
	for _, name := range action.InputSchema.Required {
		if _, ok := action.InputSchema.Properties[name]; !ok || seen[name] {
			return errors.New("invalid required action input")
		}
		seen[name] = true
	}
	return nil
}
func ValidateInputs(action Action, inputs map[string]any) error {
	for _, required := range action.InputSchema.Required {
		if _, ok := inputs[required]; !ok {
			return errors.New("a required action input is missing")
		}
	}
	for name, value := range inputs {
		property, ok := action.InputSchema.Properties[name]
		if !ok {
			return errors.New("unknown action input")
		}
		if err := validateProperty(property, value); err != nil {
			return err
		}
	}
	return nil
}

type ActionResult = apprefs.Result

func ValidateResult(raw json.RawMessage, manifest Manifest) (ActionResult, error) {
	var result ActionResult
	if len(raw) > (64<<10)+apprefs.MaxVisualURLs {
		return result, errors.New("action result exceeds 64 KiB")
	}
	if err := decodeStrict(raw, &result); err != nil {
		return result, err
	}
	previewBytes, err := result.VisualBytes()
	if err != nil {
		return result, err
	}
	if len(raw)-previewBytes > 64<<10 {
		return result, errors.New("action result exceeds its text or image budget")
	}
	if (result.Text == nil) == (result.Items == nil) {
		return result, errors.New("return either text or items, not arbitrary JSON")
	}
	if result.Items != nil {
		if len(*result.Items) > 100 {
			return result, errors.New("too many result items")
		}
		for _, item := range *result.Items {
			if item.Label == "" || item.Content == "" {
				return result, errors.New("result items need label and content")
			}
		}
	}
	result.ReadLegacyThumbnails(manifest.Publisher, manifest.App, manifest.Version)
	if _, err := result.VisualBytes(); err != nil {
		return result, err
	}
	return result, result.ValidateVisuals()
}
func HasCapability(manifest Manifest, name string) bool {
	return slices.Contains(manifest.Capabilities, name)
}
