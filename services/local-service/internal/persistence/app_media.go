package persistence

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

const (
	appMediaQuota     = 512 << 20
	appMediaFileLimit = 24 << 20
	// 224 KiB after base64. Keep room for JSON and the SDK envelope.
	appMediaChunk = 168 << 10
	appMediaCount = 4096
)

var (
	mediaID          = regexp.MustCompile("^[0-9a-f]{64}$")
	errMediaInput    = errors.New("expected a JPEG or PNG up to 24 MiB and 50 megapixels")
	errMediaTransfer = errors.New("photo transfer interrupted or out of order")
	errMediaStorage  = errors.New("could not access this copy's photo storage")
)

type AppMediaRequest struct {
	ID    string `json:"id,omitempty"`
	Part  int    `json:"part,omitempty"`
	Chunk string `json:"chunk,omitempty"`
	MIME  string `json:"mime,omitempty"`
	Final bool   `json:"final,omitempty"`
}

type AppMediaUsage struct {
	Count int   `json:"count"`
	Used  int64 `json:"used"`
	Limit int64 `json:"limit"`
}

type AppMediaResult struct {
	AppMediaUsage
	ID    string `json:"id"`
	Bytes int64  `json:"bytes"`
}

type appMediaWriter struct {
	id, session, mime string
	generation        uint64
	file              *os.File
	part              int
	expiry            *time.Timer
}

// Interrupted uploads are never published or kept for replay after restart.
func clearInterruptedPhotos(directory string) {
	instance, err := os.OpenRoot(directory)
	if err != nil {
		return
	}
	defer instance.Close()
	info, err := instance.Lstat("photos")
	if err != nil || !info.IsDir() {
		return
	}
	// Pin the checked directory for both enumeration and removal.
	photos, err := instance.OpenRoot("photos")
	if err != nil {
		return
	}
	defer photos.Close()
	if opened, err := photos.Stat("."); err != nil || !os.SameFile(info, opened) {
		return
	}
	entries, _ := fs.ReadDir(photos.FS(), ".")
	for _, entry := range entries {
		if entry.Type().IsRegular() && strings.HasPrefix(entry.Name(), ".upload-") {
			_ = photos.Remove(entry.Name())
		}
	}
}

func (app *AppDatabase) discardUploads() {
	for slot := range app.uploads {
		app.discardPhoto(slot)
	}
}

func (app *AppDatabase) discardPhoto(slot int) {
	if w := app.uploads[slot]; w != nil {
		if w.expiry != nil {
			w.expiry.Stop()
		}
		w.file.Close()
		os.Remove(w.file.Name())
		app.uploads[slot] = nil
	}
}

// Media never accepts a filesystem path. A phone request carries an
// independently verified view ID. No phone view can remove a stored file.
func (app *AppDatabase) Media(ctx context.Context, generation uint64, method string, in *AppMediaRequest, phoneSession string) (result any, err error) {
	app.mu.Lock()
	defer app.mu.Unlock()
	defer func() {
		var pathError *fs.PathError
		var linkError *os.LinkError
		if errors.As(err, &pathError) || errors.As(err, &linkError) {
			err = errMediaStorage
		}
	}()
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	if generation != app.generation || app.closed {
		return nil, ErrAppGeneration
	}
	dir := filepath.Join(app.directory, "photos")
	if err = os.Mkdir(dir, 0700); err != nil && !errors.Is(err, fs.ErrExist) {
		return nil, err
	}
	if info, err := os.Lstat(dir); err != nil || !info.IsDir() {
		return nil, errMediaStorage
	}
	if method == "media.usage" && in == nil {
		return mediaUsage(dir)
	}
	if in == nil || in.Part < 0 || in.Part > (appMediaFileLimit-1)/appMediaChunk {
		return nil, errMediaInput
	}
	if method == "media.put" {
		return app.putMedia(ctx, dir, in, phoneSession)
	}
	if !mediaID.MatchString(in.ID) || in.MIME != "" || in.Chunk != "" || in.Final {
		return nil, errMediaInput
	}
	path := filepath.Join(dir, in.ID)
	switch method {
	case "media.remove":
		if phoneSession != "" || in.Part != 0 {
			return nil, errMediaInput
		}
		err = os.Remove(path)
		if errors.Is(err, fs.ErrNotExist) {
			return map[string]bool{"removed": false}, nil
		}
		return map[string]bool{"removed": err == nil}, err
	case "media.get":
		fileInfo, err := os.Lstat(path)
		if errors.Is(err, fs.ErrNotExist) && in.Part == 0 {
			return nil, nil
		}
		offset := int64(in.Part * appMediaChunk)
		if err != nil || !fileInfo.Mode().IsRegular() || fileInfo.Size() <= offset || fileInfo.Size() > appMediaFileLimit {
			return nil, errMediaTransfer
		}
		f, err := os.Open(path)
		if err != nil {
			return nil, err
		}
		defer f.Close()
		bytes := make([]byte, min(int64(appMediaChunk), fileInfo.Size()-offset))
		if _, err = f.ReadAt(bytes, offset); err != nil {
			return nil, errMediaTransfer
		}
		mime := ""
		if in.Part == 0 {
			if bytes[0] == 0xff {
				mime = "image/jpeg"
			} else {
				mime = "image/png"
			}
		}
		return AppMediaRequest{MIME: mime, Chunk: base64.StdEncoding.EncodeToString(bytes), Final: offset+int64(len(bytes)) == fileInfo.Size()}, nil
	}
	return nil, errMediaInput
}

func mediaUsage(dir string) (AppMediaUsage, error) {
	usage := AppMediaUsage{Limit: appMediaQuota}
	files, err := os.ReadDir(dir)
	if err != nil {
		return usage, err
	}
	for _, entry := range files {
		if !mediaID.MatchString(entry.Name()) {
			continue
		}
		info, err := entry.Info()
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil || !info.Mode().IsRegular() {
			return usage, errMediaStorage
		}
		usage.Count++
		usage.Used += info.Size()
	}
	return usage, nil
}

func (app *AppDatabase) putMedia(ctx context.Context, dir string, in *AppMediaRequest, phoneSession string) (any, error) {
	if len(in.Chunk) > appMediaChunk*4/3 || len(in.Chunk) == 0 || strings.ContainsAny(in.Chunk, "\r\n") || (in.MIME != "image/jpeg" && in.MIME != "image/png") {
		return nil, errMediaInput
	}
	data, err := base64.StdEncoding.Strict().DecodeString(in.Chunk)
	if err != nil || len(data) == 0 || (!in.Final && len(data) != appMediaChunk) || len(data)+in.Part*appMediaChunk > appMediaFileLimit {
		return nil, errMediaInput
	}
	slot := 0
	if phoneSession != "" {
		slot = 1
	}
	if in.Part == 0 {
		if in.ID != "" {
			return nil, errMediaInput
		}
		app.discardPhoto(slot)
		f, err := os.CreateTemp(dir, ".upload-")
		if err != nil {
			return nil, err
		}
		app.uploads[slot] = &appMediaWriter{id: rand.Text(), generation: app.generation, file: f, mime: in.MIME, session: phoneSession}
	}
	w := app.uploads[slot]
	if w == nil || w.generation != app.generation || w.session != phoneSession || w.mime != in.MIME || w.part != in.Part || (in.Part != 0 && in.ID != w.id) {
		return nil, errMediaTransfer
	}
	if _, err = w.file.Write(data); err != nil {
		app.discardPhoto(slot)
		return nil, err
	}
	w.part++
	if !in.Final {
		if w.expiry != nil {
			w.expiry.Stop()
		}
		part := w.part
		w.expiry = time.AfterFunc(90*time.Second, func() {
			app.mu.Lock()
			defer app.mu.Unlock()
			if app.uploads[slot] == w && w.part == part {
				app.discardPhoto(slot)
			}
		})
		return map[string]string{"id": w.id}, nil
	}
	defer app.discardPhoto(slot)
	size := int64(in.Part*appMediaChunk + len(data))
	cfg, format, err := image.DecodeConfig(io.NewSectionReader(w.file, 0, size))
	if err != nil || "image/"+format != w.mime || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > 50_000_000/cfg.Height {
		return nil, errMediaInput
	}
	hash := sha256.New()
	if _, err = io.Copy(hash, io.NewSectionReader(w.file, 0, size)); err != nil {
		return nil, err
	}
	id := hex.EncodeToString(hash.Sum(nil))
	path := filepath.Join(dir, id)
	usage, err := mediaUsage(dir)
	if err != nil {
		return nil, err
	}
	info, err := os.Lstat(path)
	if err == nil {
		if !info.Mode().IsRegular() || info.Size() != size {
			return nil, errMediaStorage
		}
		return AppMediaResult{usage, id, size}, nil
	}
	if !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	if usage.Used+size > appMediaQuota || usage.Count >= appMediaCount {
		return nil, errors.New("photo storage full for this copy")
	}
	if err = w.file.Sync(); err != nil {
		return nil, err
	}
	if err = w.file.Close(); err != nil {
		return nil, err
	}
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	if err = os.Rename(w.file.Name(), path); err != nil {
		return nil, err
	}
	usage.Used += size
	usage.Count++
	return AppMediaResult{usage, id, size}, nil
}
