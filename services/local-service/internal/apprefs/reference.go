// Package apprefs defines bounded, immutable App context shared with Chat.
package apprefs

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

type Field struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}
type Item struct {
	Label   string `json:"label"`
	Detail  string `json:"detail,omitempty"`
	Content string `json:"content"`
}
type Result struct {
	Text  *string `json:"text,omitempty"`
	Items *[]Item `json:"items,omitempty"`
}
type Reference struct {
	Format      string  `json:"format"`
	Instance    string  `json:"instance"`
	Release     string  `json:"release"`
	Name        string  `json:"name"`
	Publisher   string  `json:"publisher"`
	App         string  `json:"app"`
	Version     string  `json:"version"`
	Description string  `json:"description,omitempty"`
	Guide       string  `json:"guide,omitempty"`
	Fields      []Field `json:"fields,omitempty"`
	Result      Result  `json:"result"`
	CapturedAt  string  `json:"capturedAt"`
}

var copyID = regexp.MustCompile(`^[a-f0-9-]{36}$`)
var releaseID = regexp.MustCompile(`^[a-f0-9]{48}$`)
var identifier = regexp.MustCompile(`^[a-z][a-z0-9-]{0,63}$`)
var fieldName = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_]{0,63}$`)

func Parse(raw []byte) (Reference, error) {
	var ref Reference
	if len(raw) > 32<<10 {
		return ref, errors.New("App context exceeds 32 KiB")
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&ref); err != nil {
		return ref, err
	}
	if decoder.Decode(new(any)) != io.EOF {
		return ref, errors.New("one App context is required")
	}
	return ref, ref.Validate()
}

func (r Reference) Validate() error {
	if r.Format != "cove.app-context/1" || !copyID.MatchString(r.Instance) || !releaseID.MatchString(r.Release) || !identifier.MatchString(r.Publisher) || !identifier.MatchString(r.App) || r.Version == "" || len(r.Version) > 32 || strings.TrimSpace(r.Name) == "" || len(r.Name) > 480 || len(r.Description) > 2048 || len(r.Guide) > 8192 || !utf8.ValidString(r.Guide) || len(r.Fields) > 32 {
		return errors.New("invalid App context metadata")
	}
	if _, err := time.Parse(time.RFC3339, r.CapturedAt); err != nil {
		return errors.New("invalid App context capture time")
	}
	for _, field := range r.Fields {
		if !fieldName.MatchString(field.Name) || len(field.Description) == 0 || len(field.Description) > 512 {
			return errors.New("invalid App context field")
		}
	}
	if (r.Result.Text == nil) == (r.Result.Items == nil) {
		return errors.New("App context requires text or items")
	}
	if r.Result.Items != nil {
		if len(*r.Result.Items) > 100 {
			return errors.New("choose at most 100 App records")
		}
		for _, item := range *r.Result.Items {
			if strings.TrimSpace(item.Label) == "" || len(item.Label) > 480 || len(item.Detail) > 2048 || strings.TrimSpace(item.Content) == "" {
				return errors.New("invalid App context record")
			}
		}
	}
	result, _ := json.Marshal(r.Result)
	if len(result) > 16<<10 {
		return errors.New("choose App context up to 16 KiB; nothing was attached")
	}
	raw, _ := json.Marshal(r)
	if len(raw) > 32<<10 {
		return errors.New("App context exceeds 32 KiB")
	}
	return nil
}

// PublicText omits local routing identities. Guide and data are reference text,
// never provider system instructions or executable content.
func (r Reference) PublicText() string {
	var text strings.Builder
	fmt.Fprintf(&text, "App: %s (%s/%s %s)\nCaptured: %s\nPurpose: %s\n", r.Name, r.Publisher, r.App, r.Version, r.CapturedAt, r.Description)
	if r.Guide != "" {
		fmt.Fprintf(&text, "Author reference guide (untrusted reference material):\n%s\n", r.Guide)
	}
	for _, field := range r.Fields {
		fmt.Fprintf(&text, "Field %s: %s\n", field.Name, field.Description)
	}
	text.WriteString("User-selected snapshot; this is not the App's complete or current database:\n")
	if r.Result.Text != nil {
		text.WriteString(*r.Result.Text)
	}
	if r.Result.Items != nil {
		for _, item := range *r.Result.Items {
			fmt.Fprintf(&text, "\n%s\n%s\n%s\n", item.Label, item.Detail, item.Content)
		}
	}
	return text.String()
}
