package appruntime

import (
	"encoding/json"
	"testing"
)

func TestSuggestedTextPanelDeclaration(t *testing.T) {
	for _, tc := range []struct {
		panel   string
		accepts []string
		valid   bool
	}{
		{"index.html", []string{"text/plain"}, true},
		{"", nil, true},
		{"", []string{"text/plain"}, false},
		{"index.html", []string{"text/html"}, false},
		{"index.html", []string{"text/plain", "text/plain"}, false},
	} {
		pkg := fixturePackage(t, "1.0.0")
		pkg.Manifest.Views = &Views{Panel: tc.panel, Accepts: tc.accepts}
		raw, err := json.Marshal(pkg.Manifest)
		if err != nil {
			t.Fatal(err)
		}
		pkg.Files["manifest.json"] = raw
		_, err = FromFiles(pkg.Files)
		if (err == nil) != tc.valid {
			t.Errorf("panel %q accepts %v: %v", tc.panel, tc.accepts, err)
		}
	}
}
