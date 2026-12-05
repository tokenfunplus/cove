// Package apprefs defines bounded, immutable App context shared with Chat.
package apprefs

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

type Field struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}
type Preview struct {
	Label    string `json:"label"`
	Image    string `json:"image"`
	Selected bool   `json:"selected,omitempty"`
}
type Item struct {
	Label     string    `json:"label"`
	Detail    string    `json:"detail,omitempty"`
	Content   string    `json:"content"`
	Thumbnail string    `json:"thumbnail,omitempty"`
	Previews  []Preview `json:"previews,omitempty"`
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

// Historical references can be read directly from a stored conversation or a source file.
func (r *Reference) UnmarshalJSON(raw []byte) error {
	type wire Reference
	var decoded wire
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err := d.Decode(&decoded); err != nil {
		return err
	}
	*r = Reference(decoded)
	r.Result.ReadLegacyThumbnails(r.Publisher, r.App, r.Version)
	return nil
}

func Parse(raw []byte) (Reference, error) {
	var ref Reference
	if len(raw) > (32<<10)+MaxVisualURLs {
		return ref, errors.New("App context exceeds 32 KiB")
	}
	if err := json.Unmarshal(raw, &ref); err != nil {
		return ref, err
	}
	visualBytes, err := ref.Result.VisualBytes()
	if err != nil {
		return ref, err
	}
	if len(raw)-visualBytes > 32<<10 {
		return ref, errors.New("App context exceeds 32 KiB")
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
	previewBytes, err := r.Result.VisualBytes()
	if err != nil {
		return err
	}
	if r.Result.Items != nil {
		if len(*r.Result.Items) > 100 {
			return errors.New("choose at most 100 App records")
		}
		for _, item := range *r.Result.Items {
			if err := item.ValidateThumbnail(); err != nil {
				return err
			}
			if strings.TrimSpace(item.Label) == "" || len(item.Label) > 480 || len(item.Detail) > 2048 || strings.TrimSpace(item.Content) == "" {
				return errors.New("invalid App context record")
			}
		}
	}
	result, _ := json.Marshal(r.Result)
	if len(result)-previewBytes > 16<<10 {
		return errors.New("choose App context up to 16 KiB; nothing was attached")
	}
	raw, _ := json.Marshal(r)
	if len(raw)-previewBytes > 32<<10 {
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
