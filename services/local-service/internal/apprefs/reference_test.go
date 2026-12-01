package apprefs

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestParseRequiresFieldsToMatchThePublicSchema(t *testing.T) {
	text := "Selected text"
	for _, test := range []struct {
		name  string
		field Field
		valid bool
	}{
		{"valid", Field{Name: "question_2", Description: "A saved question"}, true},
		{"invalid identifier", Field{Name: "question-text", Description: "A saved question"}, false},
		{"long identifier", Field{Name: strings.Repeat("a", 65), Description: "A saved question"}, false},
		{"missing description", Field{Name: "question"}, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			ref := Reference{
				Format: "cove.app-context/1", Instance: "12345678-1234-1234-1234-123456789abc",
				Release: strings.Repeat("a", 48), Name: "Notes", Publisher: "personal", App: "notes", Version: "1.0.0",
				Fields: []Field{test.field}, Result: Result{Text: &text}, CapturedAt: "2026-11-30T00:00:00Z",
			}
			raw, err := json.Marshal(ref)
			if err != nil {
				t.Fatal(err)
			}
			_, err = Parse(raw)
			if (err == nil) != test.valid {
				t.Fatalf("valid=%v, error=%v", test.valid, err)
			}
		})
	}
}
