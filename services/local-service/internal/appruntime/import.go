package appruntime

import (
	"errors"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

var ErrReviewChanged = errors.New("This app copy changed. Cancel and open the package again to review the current settings.")

type packagePreview struct {
	owner   string
	pkg     *Package
	review  Preview
	expires time.Time
}

// Package examples are inert, optional text. Malformed examples never block
// installation of a package with unrelated files of the same name.
type SampleExample struct {
	Title string `json:"title"`
	Text  string `json:"text"`
}

func sampleExamples(raw []byte) []SampleExample {
	var file struct {
		Examples []SampleExample `json:"examples"`
	}
	if len(raw) == 0 || len(raw) > 16<<10 || !utf8.Valid(raw) || decodeStrict(raw, &file) != nil || len(file.Examples) > 5 {
		return nil
	}
	for _, item := range file.Examples {
		if strings.TrimSpace(item.Title) == "" || strings.TrimSpace(item.Text) == "" ||
			utf8.RuneCountInString(item.Title) > 80 || utf8.RuneCountInString(item.Text) > 800 ||
			strings.IndexFunc(item.Title, unicode.IsControl) >= 0 ||
			strings.IndexFunc(item.Title+item.Text, func(r rune) bool {
				return unicode.Is(unicode.Bidi_Control, r) || (unicode.IsControl(r) && r != '\n' && r != '\r' && r != '\t')
			}) >= 0 {
			return nil
		}
	}
	return file.Examples
}

type Preview struct {
	Examples     []SampleExample `json:"examples,omitempty"`
	PublisherKey string          `json:"publisherKey,omitempty"`
	ID           string          `json:"id"`
	Manifest     Manifest        `json:"manifest"`
	Matches      []Installed     `json:"matches"`
}

func (s *Service) Preview(owner string, pkg *Package) (Preview, error) {
	// Reading manifests and optional guides must not block other sessions
	// from dismissing or consuming their previews.
	id := opaqueID()
	out, err := s.describePreview(id, pkg)
	if err != nil {
		return Preview{}, err
	}
	s.previewMu.Lock()
	defer s.previewMu.Unlock()
	now := time.Now()
	for id, item := range s.previews {
		if !now.Before(item.expires) {
			delete(s.previews, id)
		}
	}
	if len(s.previews) >= 8 {
		return Preview{}, errors.New("too many pending imports; finish an import or wait ten minutes")
	}
	s.previews[id] = packagePreview{
		owner: owner, pkg: pkg, review: out, expires: now.Add(10 * time.Minute),
	}
	return out, nil
}

// TransferPreview hands a validated package to the Browser Session created
// by its native launch. The original owner cannot read it after transfer.
func (s *Service) TransferPreview(id, from, to string) bool {
	s.previewMu.Lock()
	defer s.previewMu.Unlock()
	pending, ok := s.previews[id]
	if !ok || pending.owner != from || !time.Now().Before(pending.expires) {
		return false
	}
	pending.owner = to
	s.previews[id] = pending
	return true
}

func (s *Service) pendingPreview(owner, id string) (packagePreview, error) {
	s.previewMu.Lock()
	defer s.previewMu.Unlock()
	pending, ok := s.previews[id]
	if !ok || pending.owner != owner || !time.Now().Before(pending.expires) {
		return packagePreview{}, errors.New("import preview expired. Open the package again")
	}
	return pending, nil
}

// Each ID refers to one review, even across Launcher transfer and repeated reads.
func (s *Service) ReadPreview(owner, id string) (Preview, error) {
	pending, err := s.pendingPreview(owner, id)
	return pending.review, err
}

// DiscardPreview drops only the staged package. An install that has already
// acquired it can finish, and a repeated or unrelated dismissal is harmless.
func (s *Service) DiscardPreview(owner, id string) {
	s.previewMu.Lock()
	defer s.previewMu.Unlock()
	if pending, ok := s.previews[id]; ok && pending.owner == owner {
		delete(s.previews, id)
	}
}

func (s *Service) describePreview(id string, pkg *Package) (Preview, error) {
	out := Preview{Examples: sampleExamples(pkg.Files["sample.json"]), PublisherKey: pkg.PublisherKey, ID: id, Manifest: pkg.Manifest, Matches: []Installed{}}
	rows, err := s.List()
	if err != nil {
		return out, err
	}
	for _, row := range rows {
		if row.Manifest.Publisher == pkg.Manifest.Publisher && row.Manifest.App == pkg.Manifest.App {
			out.Matches = append(out.Matches, row)
		}
	}
	return out, nil
}

func (p Preview) matchesCopy(row persistence.BrowserInstance) bool {
	return slices.ContainsFunc(p.Matches, func(copy Installed) bool {
		return copy.ID == row.ID && copy.Revision == row.Revision &&
			copy.Generation == row.Generation && copy.ReleaseID == row.ReleaseID
	})
}
