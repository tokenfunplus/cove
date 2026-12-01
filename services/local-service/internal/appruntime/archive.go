package appruntime

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"sort"
	"strings"
)

// Bound archive overhead separately from application resources. Finder may add
// one AppleDouble entry per file, plus metadata and directory entries.
const maxArchiveEntries = 4*maxPackageFiles + 64

func FromFiles(files map[string][]byte) (*Package, error) {
	if len(files) == 0 || len(files) > maxArchiveEntries {
		return nil, errors.New("package file count is outside the allowed range")
	}
	total := 0
	clean := make(map[string][]byte, len(files))
	for name, raw := range files {
		if !safeArchivePath(name) {
			return nil, errors.New("unsafe package path")
		}
		total += len(raw)
		if total > maxPackageBytes {
			return nil, errors.New("package exceeds 32 MiB")
		}
		if finderMetadata(name) {
			continue
		}
		if !safeResource(name) {
			return nil, errors.New("unsafe package path")
		}
		if len(clean) >= maxPackageFiles {
			return nil, errors.New("too many package files")
		}
		clean[name] = raw
	}
	return validatePackage(&Package{Files: clean, ResourceID: opaqueID()})
}

func ReadArchive(raw []byte) (*Package, error) {
	reader, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return nil, errors.New("choose a ZIP-based .coveapp package or an App folder")
	}
	if len(reader.File) > maxArchiveEntries {
		return nil, errors.New("too many archive entries")
	}
	files := map[string][]byte{}
	seen := map[string]bool{}
	total := 0
	for _, file := range reader.File {
		name := strings.TrimSuffix(file.Name, "/")
		if !safeArchivePath(name) || seen[name] || file.Mode()&fs.ModeSymlink != 0 {
			return nil, errors.New("unsafe, duplicate or symlink archive entry")
		}
		seen[name] = true
		metadata := finderMetadata(name)
		if !metadata && !safeResource(name) {
			return nil, errors.New("unsafe archive entry")
		}
		if file.FileInfo().IsDir() {
			continue
		}
		if !metadata && len(files) >= maxPackageFiles {
			return nil, errors.New("too many package files")
		}
		source, err := file.Open()
		if err != nil {
			return nil, err
		}
		data, readErr := io.ReadAll(io.LimitReader(source, int64(maxPackageBytes-total)+1))
		closeErr := source.Close()
		if readErr != nil {
			return nil, readErr
		}
		if closeErr != nil {
			return nil, closeErr
		}
		total += len(data)
		if total > maxPackageBytes {
			return nil, errors.New("expanded package exceeds 32 MiB")
		}
		if !metadata {
			files[file.Name] = data
		}
	}
	return FromFiles(files)
}

func (pkg *Package) Digest() string {
	keys := make([]string, 0, len(pkg.Files))
	for key := range pkg.Files {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	hash := sha256.New()
	for _, key := range keys {
		content := sha256.Sum256(pkg.Files[key])
		hash.Write([]byte(key))
		hash.Write([]byte{0})
		hash.Write(content[:])
	}
	return hex.EncodeToString(hash.Sum(nil))
}

func (pkg *Package) Archive() ([]byte, error) {
	var out bytes.Buffer
	writer := zip.NewWriter(&out)
	keys := make([]string, 0, len(pkg.Files))
	for key := range pkg.Files {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		file, err := writer.Create(key)
		if err != nil {
			return nil, err
		}
		if _, err = file.Write(pkg.Files[key]); err != nil {
			return nil, err
		}
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}
