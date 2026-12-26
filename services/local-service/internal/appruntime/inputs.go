package appruntime

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

const BrowserSelection = "cove.browser-selection/1"

const BrowserTable = "cove.browser-table/1"

// BrowserTabs is only an optional extension input. Never add it to the
// manifest decoder or persist it in the registry read by older hosts.
const BrowserTabs = "cove.browser-tabs/1"

const optionalInputsFile = "cove-optional-inputs.json"

// A package can offer a newer input without making it a requirement for older
// manifest parsers. This is a list of input IDs, never a list of permissions.
// Unknown future IDs are inert. A malformed list contributes no inputs.
func optionalInputs(raw []byte) (InputDeclarations, error) {
	var ids []string
	if len(raw) > 4096 || json.Unmarshal(raw, &ids) != nil || ids == nil || len(ids) > 16 {
		return nil, fmt.Errorf("%s: expected up to 16 input IDs in a JSON array (4 KiB maximum)", optionalInputsFile)
	}
	var inputs InputDeclarations
	for i, id := range ids {
		if id == "" || strings.TrimSpace(id) != id || slices.Contains(ids[:i], id) {
			return nil, fmt.Errorf("%s: invalid or duplicate input ID at index %d", optionalInputsFile, i)
		}
		if id == BrowserTable || id == BrowserTabs {
			inputs = append(inputs, InputDeclaration{Type: id})
		}
	}
	return inputs, nil
}

func registryInputs(inputs InputDeclarations) InputDeclarations {
	return slices.DeleteFunc(slices.Clone(inputs), func(input InputDeclaration) bool {
		return input.Type == BrowserTable || input.Type == BrowserTabs
	})
}

// Recover only the direct declaration omitted from the Beta 26 registry.
// Cache its position since admission can run on every SDK request.
func (s *Service) installedInputs(releaseID string, indexed InputDeclarations) InputDeclarations {
	table := InputDeclaration{Type: BrowserTable}
	if slices.Contains(indexed, table) {
		return indexed
	}
	position, ok := s.tablePositions.Load(releaseID)
	if !ok {
		raw, err := s.releaseFile(releaseID, "manifest.json")
		var declared struct {
			Accepts InputDeclarations
		}
		if err != nil || json.Unmarshal(raw, &declared) != nil || !slices.Equal(registryInputs(declared.Accepts), indexed) {
			return indexed
		}
		position = slices.Index(declared.Accepts, table)
		s.tablePositions.Store(releaseID, position)
	}
	if i := position.(int); i >= 0 && i <= len(indexed) {
		return slices.Insert(indexed, i, table)
	}
	return indexed
}

// ExtensionInputs resolves the immutable resources of the installed release,
// including releases installed before this host supported optional inputs.
// Optional inputs never change the app's direct declarations.
func (s *Service) ExtensionInputs(releaseID string, manifest Manifest) InputDeclarations {
	inputs := append(InputDeclarations{}, manifest.Accepts...)
	raw, err := s.Resource(releaseID, optionalInputsFile)
	if err != nil {
		return inputs
	}
	optional, err := optionalInputs(raw)
	if err != nil {
		return inputs
	}
	for _, input := range optional {
		if !slices.Contains(inputs, input) {
			inputs = append(inputs, input)
		}
	}
	return inputs
}

// SupportedExtensionInputTypes also includes inputs available only to the
// paired extension. Older hosts must still be able to read the registry.
func SupportedExtensionInputTypes() []string {
	return append(SupportedInputTypes(), BrowserTabs)
}

func SupportedInputTypes() []string { return []string{BrowserSelection, BrowserTable} }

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
