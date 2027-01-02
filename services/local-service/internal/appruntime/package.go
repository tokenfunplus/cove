// Package appruntime implements App-owned browser interfaces and their local
// installation, author tools and host capability admission.
package appruntime

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/apprefs"
)

const Format = "cove.browser-app/1"
const maxPackageBytes = 32 << 20
const maxPackageFiles = 512

var identifier = regexp.MustCompile(`^[a-z][a-z0-9-]{0,63}$`)
var version = regexp.MustCompile(`^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$`)

type Assistant struct {
	Guide         string          `json:"guide"`
	ContextAction string          `json:"contextAction,omitempty"`
	Fields        []apprefs.Field `json:"fields,omitempty"`
}
type Views struct {
	Chat       string   `json:"chat,omitempty"`
	SuggestFor []string `json:"suggestFor,omitempty"`
	Accepts    []string `json:"accepts,omitempty"`
	Inline     string   `json:"inline,omitempty"`
	Panel      string   `json:"panel,omitempty"`
	Page       string   `json:"page,omitempty"`
}

type Manifest struct {
	Accepts        InputDeclarations `json:"accepts,omitempty"`
	MinHostVersion string            `json:"min_host_version,omitempty"`
	Assistant      *Assistant        `json:"assistant,omitempty"`
	Views          *Views            `json:"views,omitempty"`
	Format         string            `json:"format"`
	Publisher      string            `json:"publisher"`
	App            string            `json:"app"`
	Name           string            `json:"name"`
	Description    string            `json:"description,omitempty"`
	Icon           string            `json:"icon,omitempty"`
	Actions        []Action          `json:"actions,omitempty"`
	Version        string            `json:"version"`
	Entry          string            `json:"entry"`
	Capabilities   []string          `json:"capabilities"`
}

type Package struct {
	HasWasm      bool
	Warnings     []string
	Manifest     Manifest
	Files        map[string][]byte
	PublisherKey string
	ResourceID   string
}

func opaqueID() string {
	var b [24]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic("secure random unavailable")
	}
	return hex.EncodeToString(b[:])
}

// Finder metadata is not part of the application resource set or its signature.
func finderMetadata(name string) bool {
	for _, part := range strings.Split(name, "/") {
		if part == ".DS_Store" || part == "__MACOSX" || strings.HasPrefix(part, "._") {
			return true
		}
	}
	return false
}

func safeArchivePath(name string) bool {
	return name != "" && fs.ValidPath(name) && !strings.ContainsAny(name, "\\\x00:?#")
}

func supportedResource(name string) bool {
	switch strings.ToLower(path.Ext(name)) {
	case ".html", ".js", ".mjs", ".wasm", ".css", ".json", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".woff", ".woff2", ".txt", ".md", ".mp3":
		return true
	}
	return false
}

func safeResource(name string) bool {
	return name != "" && fs.ValidPath(name) && !strings.ContainsAny(name, "\\\x00:?#") && !strings.HasPrefix(name, ".") && !strings.Contains(name, "/.")
}

func decodeStrict(raw []byte, target any) error {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	decoder.UseNumber()
	if err := decoder.Decode(target); err != nil {
		return err
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return errors.New("one JSON value is required")
	}
	return nil
}

// LoadDirectory takes an immutable in-memory snapshot. It does not serve files
// from a mutable author directory or follow symlinks into the user's machine.
// Excluded files are rejected by identity, including hard links and path aliases.
func LoadDirectory(root string, excludedFiles ...os.FileInfo) (*Package, error) {
	absolute, err := filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	info, err := os.Lstat(absolute)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return nil, errors.New("select a real app directory")
	}
	pkg := &Package{Files: map[string][]byte{}, ResourceID: opaqueID()}
	total := 0
	err = filepath.WalkDir(absolute, func(file string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if file == absolute {
			return nil
		}
		relative, err := filepath.Rel(absolute, file)
		if err != nil {
			return err
		}
		name := filepath.ToSlash(relative)
		if !safeArchivePath(name) || entry.Type()&os.ModeSymlink != 0 {
			return fmt.Errorf("unsafe app resource %q", name)
		}
		if finderMetadata(name) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !safeResource(name) {
			return fmt.Errorf("unsafe app resource %q", name)
		}
		if entry.IsDir() {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		if !info.Mode().IsRegular() {
			return errors.New("app resources must be regular files")
		}
		if len(pkg.Files) >= maxPackageFiles || info.Size() > maxPackageBytes-int64(total) {
			return errors.New("app package exceeds file or size limit")
		}
		if !supportedResource(name) {
			return fmt.Errorf("unsupported app resource type %q", name)
		}
		fileHandle, err := os.Open(file)
		if err != nil {
			return err
		}
		openedInfo, err := fileHandle.Stat()
		if err != nil {
			fileHandle.Close()
			return err
		}
		for _, excluded := range excludedFiles {
			if os.SameFile(openedInfo, excluded) {
				fileHandle.Close()
				return fmt.Errorf("app resource %q refers to an excluded file. You must keep signing keys outside the source directory", name)
			}
		}
		raw, readErr := io.ReadAll(io.LimitReader(fileHandle, int64(maxPackageBytes-total)+1))
		closeErr := fileHandle.Close()
		if readErr != nil {
			return readErr
		}
		if closeErr != nil {
			return closeErr
		}
		total += len(raw)
		if total > maxPackageBytes {
			return errors.New("app package exceeds expanded size limit")
		}
		pkg.Files[name] = raw
		return nil
	})
	if err != nil {
		return nil, err
	}
	return validatePackage(pkg)
}

func validatePackage(pkg *Package) (*Package, error) {
	var header struct {
		Format  string `json:"format"`
		Minimum string `json:"min_host_version"`
	}
	if err := json.Unmarshal(pkg.Files["manifest.json"], &header); err != nil {
		return nil, fmt.Errorf("manifest.json: %w", err)
	}
	if header.Format != Format {
		return nil, fmt.Errorf("unsupported App format %q; update Cove or download a compatible App", header.Format)
	}
	if err := checkHostVersion(header.Minimum); err != nil {
		return nil, err
	}
	var budget wasmBudget
	for name, raw := range pkg.Files {
		if path.Ext(name) == ".html" && regexp.MustCompile(`(?i)<(?:script|link)\b[^>]*(?:src|href)\s*=\s*["']?(?:https?:|//)`).Match(raw) {
			return nil, fmt.Errorf("%s loads remote code or styles; bundle dependencies locally instead of using a CDN", name)
		}
		if !supportedResource(name) {
			return nil, fmt.Errorf("unsupported app resource type %q", name)
		}
		if strings.EqualFold(path.Ext(name), ".wasm") {
			if err := budget.checkModule(raw); err != nil {
				return nil, fmt.Errorf("invalid WebAssembly module %q: %w", name, err)
			}
			pkg.HasWasm = true
		}
	}
	if err := decodeStrict(pkg.Files["manifest.json"], &pkg.Manifest); err != nil {
		return nil, fmt.Errorf("manifest: %w", err)
	}
	// encoding/json matches struct fields case-insensitively. Keep the input
	// declaration spelling identical to the public manifest schema.
	if pkg.Manifest.Accepts != nil {
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(pkg.Files["manifest.json"], &fields); err != nil {
			return nil, err
		}
		for key := range fields {
			if key != "accepts" && strings.EqualFold(key, "accepts") {
				return nil, fmt.Errorf("manifest: unknown field %q, use accepts", key)
			}
		}
	}
	m := pkg.Manifest
	if m.Format != Format || !identifier.MatchString(m.Publisher) || !identifier.MatchString(m.App) || !version.MatchString(m.Version) || len(m.Name) == 0 || utf8.RuneCountInString(m.Name) > 120 || !safeResource(m.Entry) || path.Ext(m.Entry) != ".html" {
		return nil, errors.New("invalid browser App manifest")
	}
	if _, ok := pkg.Files[m.Entry]; !ok {
		return nil, errors.New("app entry is missing")
	}
	for _, capability := range m.Capabilities {
		hostCapability, _ := hostToolCapability(capability)
		if capability != "ai.generate" && capability != "chat.attach" && (hostCapability == "" || hostCapability != capability) {
			return nil, errors.New("unsupported app capability")
		}
	}
	if m.Icon != "" {
		if !safeResource(m.Icon) {
			return nil, errors.New("invalid app icon")
		}
		if _, ok := pkg.Files[m.Icon]; !ok {
			return nil, errors.New("app icon is missing")
		}
	}
	if len(m.Description) > 2048 || len(m.Actions) > 24 {
		return nil, errors.New("app metadata is too large")
	}
	names := map[string]bool{}
	for _, action := range m.Actions {
		if names[action.Name] {
			return nil, errors.New("duplicate action name")
		}
		names[action.Name] = true
		if err := ValidateAction(action); err != nil {
			return nil, err
		}
	}
	if m.Views != nil {
		if m.Views.SuggestFor != nil && (m.Views.Panel == "" || len(m.Views.SuggestFor) < 1 || len(m.Views.SuggestFor) > 4) {
			return nil, errors.New("views.suggestFor requires a panel and one to four example requests")
		}
		for _, sample := range m.Views.SuggestFor {
			if strings.TrimSpace(sample) == "" || strings.ContainsRune(sample, 0) || utf8.RuneCountInString(sample) > 160 {
				return nil, errors.New("panel examples must contain between 1 and 160 characters")
			}
		}
		if m.Views.Accepts != nil && (len(m.Views.Accepts) != 1 || m.Views.Accepts[0] != "text/plain" || m.Views.Panel == "") {
			return nil, errors.New("views.accepts requires a panel and a supported chat result type")
		}
		if mode := m.Views.Chat; mode != "" {
			if (mode != "view" && mode != "summary") || len(m.Views.Accepts) == 0 {
				return nil, errors.New("views.chat requires view or summary and a plain-text panel")
			}
			if mode == "summary" && !slices.Contains(m.Capabilities, "chat.attach") {
				return nil, errors.New("views.chat summary requires chat.attach")
			}
		}
		for _, entry := range []string{m.Views.Inline, m.Views.Panel, m.Views.Page} {
			if entry == "" {
				continue
			}
			if !safeResource(entry) || path.Ext(entry) != ".html" || pkg.Files[entry] == nil {
				return nil, errors.New("app view must reference a packaged HTML file")
			}
		}
	}
	if m.Assistant != nil {
		a := m.Assistant
		if !safeResource(a.Guide) || path.Ext(a.Guide) != ".md" || len(pkg.Files[a.Guide]) == 0 || len(pkg.Files[a.Guide]) > 8192 || !utf8.Valid(pkg.Files[a.Guide]) {
			return nil, errors.New("assistant.guide must reference a packaged UTF-8 Markdown file up to 8 KiB")
		}
		if len(a.Fields) > 32 {
			return nil, errors.New("declare at most 32 assistant fields")
		}
		fields := map[string]bool{}
		for _, field := range a.Fields {
			if !inputName.MatchString(field.Name) || len(field.Description) == 0 || len(field.Description) > 512 || fields[field.Name] {
				return nil, errors.New("invalid or duplicate assistant field")
			}
			fields[field.Name] = true
		}
		if a.ContextAction != "" {
			found := false
			for _, action := range m.Actions {
				if action.Name == a.ContextAction {
					found = true
					if len(action.InputSchema.Required) > 0 {
						return nil, errors.New("assistant.contextAction must accept an empty input object")
					}
				}
			}
			if !found {
				return nil, errors.New("assistant.contextAction must name a declared action")
			}
		}
	}
	if err := pkg.verifySignature(); err != nil {
		return nil, err
	}
	pkg.Warnings = authorWarnings(pkg)
	return pkg, nil
}

func authorWarnings(pkg *Package) []string {
	var warnings []string
	if raw, ok := pkg.Files[optionalInputsFile]; ok {
		if _, err := optionalInputs(raw); err != nil {
			warnings = append(warnings, err.Error())
		}
	}
	for name, raw := range pkg.Files {
		if path.Ext(name) != ".html" && path.Ext(name) != ".js" && path.Ext(name) != ".mjs" {
			continue
		}
		if path.Base(name) == "cove-sdk.js" {
			warnings = append(warnings, name+": do not bundle the SDK; reference /cove-sdk.js from Cove")
		}
		if regexp.MustCompile(`\bpostMessage\s*\(`).Match(raw) {
			warnings = append(warnings, name+": direct postMessage found; use the documented Cove SDK")
		}
		for _, item := range []struct{ code, capability string }{
			{"cove.ai.generate", "ai.generate"}, {"cove.chat.addToDraft", "chat.attach"},
			{"cove.camera.capture", "camera.capture"},
			{"cove.local.orient", "local.orient"},
			{"cove.local.table", "local.table"},
			{"cove.local.denoise", "local.denoise"},
			{"cove.local.segments", "local.segments"},
			{"cove.local.cutout", "local.cutout"},
			{"cove.local.layout", "local.layout"},
			{"cove.local.unwarp", "local.unwarp"},
			{"cove.local.depth", "local.depth"},
			{"cove.local.embed", "local.embed"},
			{"cove.local.rerank", "local.rerank"},
			{"cove.web.readPage", "web.readPage"}, {"cove.files.open", "files.open"}, {"cove.files.save", "files.save"},
			{"cove.media.export", "files.save"},
			{"cove.audio.open", "audio.open"}, {"cove.audio.save", "files.save"},
			{"cove.speech.speak", "speech.speak"}, {"cove.speech.transcribe", "speech.transcribe"},
			{"cove.speech.record", "speech.record"},
			{"cove.images.recognize", "images.recognize"}, {"cove.images.generate", "images.generate"},
			{"cove.images.extractText", "images.extractText"}, {"cove.images.removeBackground", "images.removeBackground"},
		} {
			if !bytes.Contains(raw, []byte(item.code)) {
				continue
			}
			declared := false
			for _, capability := range pkg.Manifest.Capabilities {
				if capability == item.capability {
					declared = true
				}
			}
			if !declared {
				warnings = append(warnings, name+": "+item.code+" requires manifest capability "+item.capability)
			}
		}
	}
	sort.Strings(warnings)
	return warnings
}
