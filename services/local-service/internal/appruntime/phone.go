package appruntime

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"path"
	"slices"
	"strings"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

// PhoneCopy is retained on the Mac. The channel uses a fresh handle per grant.
type PhoneCopy struct {
	ID, Name, Release     string
	Generation, Revision  uint64
	CanAttach, CanReceive bool
	CanCapture            bool
	CanExport             bool
	Edit, Delete          bool
	PhotoSession          string
}

// The phone sandbox cannot load packaged WebAssembly. Use the immutable
// release flag both when offering a copy and when validating a grant.
func (s *Service) phoneRelease(row persistence.BrowserInstance) (persistence.BrowserRelease, bool) {
	if !row.Enabled || row.PendingUpgrade {
		return persistence.BrowserRelease{}, false
	}
	release, err := s.Store.Release(row.ReleaseID)
	return release, err == nil && !release.HasWasm
}

func (s *Service) PhoneCopies() []PhoneCopy {
	if s == nil || s.Store == nil {
		return nil
	}
	var copies []PhoneCopy
	names := make(map[string]int)
	for _, row := range s.Store.List() {
		release, ok := s.phoneRelease(row)
		var manifest Manifest
		if !ok || decodeStrict(release.Manifest, &manifest) != nil {
			continue
		}
		name := row.Name
		if !strings.EqualFold(row.Name, manifest.Name) {
			name = manifest.Name + " · " + row.Name
		}
		names[name]++
		allowed := func(method string) bool {
			return HasCapability(manifest, method) && slices.Contains(row.Grants, method)
		}
		copies = append(copies, PhoneCopy{ID: row.ID, Name: name, Release: row.ReleaseID, Generation: row.Generation, Revision: row.Revision,
			CanExport:  allowed("files.save"),
			CanReceive: !row.CloudEnabled, CanAttach: allowed("chat.attach"), CanCapture: allowed("camera.capture")})
	}
	for i, c := range copies {
		if names[c.Name] > 1 {
			copies[i].Name += " · " + c.ID[:min(8, len(c.ID))]
		}
	}
	return copies
}

func (s *Service) PhoneCopyValid(c PhoneCopy) bool {
	if s == nil || s.Store == nil || c.ID == "" {
		return false
	}
	row, err := s.Store.Instance(c.ID)
	if err != nil || row.ReleaseID != c.Release || row.Revision != c.Revision || row.Generation != c.Generation {
		return false
	}
	_, ok := s.phoneRelease(row)
	return ok
}

type phoneBundle struct {
	Entry           string            `json:"entry"`
	Files           map[string][]byte `json:"files"`
	SDK             []byte            `json:"sdk"`
	Media           []string          `json:"media,omitempty"`
	SpeechRoles     []PhoneSpeechRole `json:"speechRoles,omitempty"`
	GenerationRoles []string          `json:"generationRoles,omitempty"`
}

// PhonePage holds the interface and its immutable, view-scoped media snapshot.
// Requests can only select bytes in this map, never a path on the Mac.
type PhonePage struct {
	Bundle []byte
	Media  map[string][]byte
}

// Use a snapshot of packaged interface resources. Never export the desktop
// container, host credentials, model settings, guide or instance database.
func (s *Service) PhonePage(ctx context.Context, c PhoneCopy, deferMedia bool, models PhoneModels) (*PhonePage, error) {
	if !s.PhoneCopyValid(c) {
		return nil, persistence.ErrAppGeneration
	}
	pkg, err := s.Package(c.Release)
	if err != nil {
		return nil, err
	}
	entry := pkg.Manifest.Entry
	if v := pkg.Manifest.Views; v != nil && v.Page != "" {
		entry = v.Page
	}
	page := &PhonePage{Media: make(map[string][]byte)}
	bundle := phoneBundle{Entry: entry, Files: pkg.Files, SDK: sdkSource()}
	if models.copy == c && models.Speech {
		bundle.SpeechRoles = s.PhoneSpeechRoles(c)
	}
	if models.copy == c && models.Generation != "" {
		bundle.GenerationRoles = s.phoneGenerationRoles(ctx, c, models.target)
	}
	for name, data := range pkg.Files {
		if name == "manifest.json" || path.Ext(name) == ".md" || (pkg.Manifest.Assistant != nil && name == pkg.Manifest.Assistant.Guide) || (path.Ext(name) == ".html" && name != entry) {
			delete(pkg.Files, name)
		} else if deferMedia && path.Ext(name) == ".mp3" && len(data) > 0 {
			page.Media[name] = data
			bundle.Media = append(bundle.Media, name)
			delete(pkg.Files, name)
		}
	}
	slices.Sort(bundle.Media)
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	w, _ := gzip.NewWriterLevel(&buf, gzip.BestSpeed)
	if err := json.NewEncoder(w).Encode(bundle); err != nil {
		return nil, err
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	if !s.PhoneCopyValid(c) {
		return nil, persistence.ErrAppGeneration
	}
	page.Bundle = buf.Bytes()
	return page, ctx.Err()
}

type phoneSQLRequest struct {
	Media      *persistence.AppMediaRequest    `json:"media,omitempty"`
	Method     string                          `json:"method"`
	Statement  *persistence.AppSQLStatement    `json:"statement,omitempty"`
	Statements []persistence.AppSQLStatement   `json:"statements,omitempty"`
	Steps      [][]persistence.AppSQLStatement `json:"steps,omitempty"`
}

var ErrPhoneSchema = errors.New("open this app on your Mac first")

// PhoneRPC deliberately has a narrower schema than desktop RPC. A remote
// startup can verify the installed migration history but cannot change it.
func (s *Service) PhoneRPC(ctx context.Context, c PhoneCopy, raw []byte) (any, error) {
	var in phoneSQLRequest
	invalid := errors.New("unsupported phone app request")
	if err := decodeStrict(raw, &in); err != nil {
		return nil, invalid
	}
	if in.Media != nil && !strings.HasPrefix(in.Method, "media.") {
		return nil, invalid
	}
	s.Store.Changes.Lock()
	defer s.Store.Changes.Unlock()
	if !s.PhoneCopyValid(c) {
		return nil, persistence.ErrAppGeneration
	}
	db, err := s.Store.Database(c.ID, c.Generation, false)
	if err != nil {
		return nil, err
	}
	switch in.Method {
	case "media.get", "media.usage", "media.put":
		if in.Statement != nil || in.Statements != nil || in.Steps != nil || c.PhotoSession == "" ||
			(in.Method == "media.put" && !c.Edit) {
			return nil, invalid
		}
		return db.Media(ctx, c.Generation, in.Method, in.Media, c.PhotoSession)
	case "sql.dataVersion":
		if in.Statement != nil || in.Statements != nil || in.Steps != nil {
			return nil, invalid
		}
		return db.DataVersion(ctx, c.Generation)
	case "sql.migrate":
		if in.Statement != nil || in.Statements != nil || in.Steps == nil {
			return nil, invalid
		}
		n, err := db.VerifyPhoneSchema(ctx, c.Generation, in.Steps)
		if err != nil {
			return nil, ErrPhoneSchema
		}
		return n, nil
	case "sql.query", "sql.execute":
		if in.Statement == nil || in.Statements != nil || in.Steps != nil {
			return nil, invalid
		}
		in.Statements = []persistence.AppSQLStatement{*in.Statement}
	case "sql.transaction":
		if in.Statement != nil || in.Statements == nil || in.Steps != nil {
			return nil, invalid
		}
	default:
		return nil, invalid
	}
	if in.Method != "sql.query" && !c.Edit {
		return nil, errors.New("phone access is read-only")
	}
	value, err := db.PhoneSQL(ctx, c.Generation, c.Edit && c.Delete, in.Method, in.Statements)
	if in.Method == "sql.transaction" {
		return map[string]bool{"ok": err == nil}, err
	}
	return value, err
}
