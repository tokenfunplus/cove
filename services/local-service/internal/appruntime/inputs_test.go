package appruntime

import (
	"bytes"
	"encoding/json"
	"os"
	"reflect"
	"strings"
	"testing"
)

func TestOptionalInputs(t *testing.T) {
	tabs, err := optionalInputs([]byte(`["cove.browser-tabs/1","future.input/1","cove.browser-table/1"]`))
	if err != nil || !reflect.DeepEqual(tabs, InputDeclarations{{BrowserTabs}, {BrowserTable}}) || len(registryInputs(tabs)) != 0 {
		t.Fatalf("unexpected optional inputs: %v, %v", tabs, err)
	}
	for _, raw := range []string{
		`["cove.browser-tabs/1","cove.browser-tabs/1"]`, `["cove.browser-tabs/1",null]`,
		"", "null", "{}", `["cove.browser-table/1",null]`, `["cove.browser-table/1",3]`,
		`["cove.browser-table/1","cove.browser-table/1"]`, `["cove.browser-table/1"][]`,
		`[{"type":"cove.browser-table/1"}]`, `["cove.browser-table/1"," "]`,
		strings.Repeat(" ", 4096) + `["cove.browser-table/1"]`,
		`["cove.browser-table/1","a","b","c","d","e","f","g","h","i","j","k","l","m","n","o","p"]`,
	} {
		d, err := optionalInputs([]byte(raw))
		if err == nil || len(d) > 0 {
			t.Errorf("expected an inert malformed input list, got %v, %v", d, err)
		}
	}
	pkg, err := LoadDirectory("testdata/excerpt")
	if err != nil {
		t.Fatal(err)
	}
	before := pkg.Digest()
	pkg.Files[optionalInputsFile] = []byte(`["cove.browser-table/1",false]`)
	if _, err := validatePackage(pkg); err != nil || !strings.Contains(strings.Join(pkg.Warnings, " "), optionalInputsFile) {
		t.Fatalf("malformed optional inputs should warn and leave the base package usable: %v", err)
	}
	if pkg.Digest() == before {
		t.Fatal("optional inputs must be covered by the package digest")
	}
}

func TestBrowserSelectionDeclaration(t *testing.T) {
	pkg, err := LoadDirectory("testdata/excerpt")
	if err != nil || !reflect.DeepEqual(pkg.Manifest.Accepts, InputDeclarations{{BrowserSelection}}) {
		t.Fatalf("fixture: %v", err)
	}
	manifest := pkg.Files["manifest.json"]
	pkg.Files["manifest.json"] = bytes.Replace(manifest, []byte(`"accepts"`), []byte(`"Accepts"`), 1)
	if _, err := validatePackage(pkg); err == nil || !strings.Contains(err.Error(), "use accepts") {
		t.Fatalf("misspelled declaration: %v", err)
	}
	for _, tt := range []struct{ value, diagnostic string }{
		{"null", "accepts must be an array"},
		{"[]", ""},
		{`[{"type":"cove.browser-table/1"},{"type":"cove.browser-selection/1"}]`, ""},
		{`[{"type":"cove.browser-tabs/1"}]`, "accepts[0].type"},
		{`[{"type":"cove.browser-table/1","script":"ignored"}]`, "accepts[0].script"},
		{`[{"type":"cove.browser-table/1"},{"type":"cove.browser-table/1"}]`, "duplicate"},
		{`["cove.browser-selection/1"]`, "accepts[0]"},
		{`[{"type":"cove.browser-selection/2"}]`, "accepts[0].type"},
		{`[{"type":"cove.browser-selecton/1"}]`, "cove.browser-selecton/1"},
		{`[{"type":"cove.browser-selection/1","action":"save"}]`, "accepts[0].action"},
		{`[{"type":"cove.browser-selection/1"},{"type":"cove.browser-selection/1"}]`, "accepts[1].type"},
	} {
		var d InputDeclarations
		err := json.Unmarshal([]byte(tt.value), &d)
		if tt.diagnostic == "" && err != nil || tt.diagnostic != "" && (err == nil || !strings.Contains(err.Error(), tt.diagnostic)) {
			t.Errorf("%s: %v", tt.value, err)
		}
	}
	raw, err := os.ReadFile("../../../../docs/browser-app-manifest.schema.json")
	if err != nil {
		t.Fatal(err)
	}
	var schema struct {
		Properties map[string]struct {
			Items struct {
				Properties map[string]struct{ Enum []string }
			}
		}
	}
	if err := json.Unmarshal(raw, &schema); err != nil || !reflect.DeepEqual(schema.Properties["accepts"].Items.Properties["type"].Enum, SupportedInputTypes()) {
		t.Fatalf("author schema disagrees with host: %v", err)
	}
}
