package appruntime

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

const BrowserSelection = "cove.browser-selection/1"

func SupportedInputTypes() []string { return []string{BrowserSelection} }

type InputDeclaration struct {
	Type string `json:"type"`
}

type InputDeclarations []InputDeclaration

func (d *InputDeclarations) UnmarshalJSON(data []byte) error {
	var entries []json.RawMessage
	supported := SupportedInputTypes()
	if err := json.Unmarshal(data, &entries); err != nil || entries == nil {
		return fmt.Errorf("accepts must be an array of input objects; supported types: %s", strings.Join(supported, ", "))
	}
	result := make(InputDeclarations, 0, len(entries))
	seen := map[string]bool{}
	for i, entry := range entries {
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(entry, &fields); err != nil || fields == nil {
			return fmt.Errorf("accepts[%d]: expected an input object, got %.120s; supported types: %s", i, entry, strings.Join(supported, ", "))
		}
		var kind string
		raw := fields["type"]
		if err := json.Unmarshal(raw, &kind); err != nil || !slices.Contains(supported, kind) {
			return fmt.Errorf("accepts[%d].type: unsupported or missing value %.120s; supported types: %s", i, raw, strings.Join(supported, ", "))
		}
		for field := range fields {
			if field != "type" {
				return fmt.Errorf("accepts[%d].%s: %s only accepts the type field", i, field, kind)
			}
		}
		if seen[kind] {
			return fmt.Errorf("accepts[%d].type: duplicate %q", i, kind)
		}
		seen[kind] = true
		result = append(result, InputDeclaration{Type: kind})
	}
	*d = result
	return nil
}
