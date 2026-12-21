package persistence

import (
	"bytes"
	"encoding/base64"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"math/rand/v2"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func photoDB(t *testing.T, dir string) *AppDatabase {
	t.Helper()
	db, err := OpenAppDatabase(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func photoFixture(t *testing.T, edge int) []byte {
	t.Helper()
	pixels := image.NewNRGBA(image.Rect(0, 0, edge, edge))
	random := rand.New(rand.NewPCG(1, 2))
	for i := range pixels.Pix {
		pixels.Pix[i] = byte(random.Uint32())
	}
	var out bytes.Buffer
	if err := png.Encode(&out, pixels); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func TestAppMediaRoundTrip(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	db := photoDB(t, dir)
	raw := photoFixture(t, 250)
	head := &AppMediaRequest{MIME: "image/png", Chunk: base64.StdEncoding.EncodeToString(raw[:appMediaChunk])}
	begin, err := db.Media(ctx, 1, "media.put", head, "phone")
	if err != nil {
		t.Fatal(err)
	}
	status, err := db.Media(ctx, 1, "media.usage", nil, "")
	if err != nil || status.(AppMediaUsage).Count != 0 {
		t.Fatal("incomplete photos must stay private", status, err)
	}
	tail := &AppMediaRequest{ID: begin.(map[string]string)["id"], MIME: "image/png", Part: 1, Final: true, Chunk: base64.StdEncoding.EncodeToString(raw[appMediaChunk:])}
	for _, view := range []string{"", "another phone view"} {
		if _, err = db.Media(ctx, 1, "media.put", tail, view); !errors.Is(err, errMediaTransfer) {
			t.Fatalf("accepted another view's transfer: %v", err)
		}
	}
	saved, err := db.Media(ctx, 1, "media.put", tail, "phone")
	if err != nil {
		t.Fatal(err)
	}
	item := saved.(AppMediaResult)
	if item.Bytes != int64(len(raw)) || item.Count != 1 || item.Used != item.Bytes || item.Limit != appMediaQuota || !mediaID.MatchString(item.ID) {
		t.Fatal(item)
	}
	if _, err = db.Media(ctx, 1, "media.put", tail, "phone"); !errors.Is(err, errMediaTransfer) {
		t.Fatalf("accepted replay: %v", err)
	}
	begin, err = db.Media(ctx, 1, "media.put", head, "")
	if err != nil {
		t.Fatal(err)
	}
	tail.ID = begin.(map[string]string)["id"]
	if second, err := db.Media(ctx, 1, "media.put", tail, ""); err != nil || second != item {
		t.Fatal("duplicate changed usage", second, err)
	}
	req := &AppMediaRequest{ID: item.ID}
	if other, err := photoDB(t, t.TempDir()).Media(ctx, 1, "media.get", req, ""); other != nil || err != nil {
		t.Fatal("another copy could read the photo", err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	db = photoDB(t, dir)
	for part, want := range []string{head.Chunk, tail.Chunk} {
		got, err := db.Media(ctx, 1, "media.get", &AppMediaRequest{ID: item.ID, Part: part}, "")
		if err != nil {
			t.Fatal(err)
		}
		chunk := got.(AppMediaRequest)
		if chunk.Chunk != want || (part == 0 && chunk.MIME != head.MIME) || chunk.Final != (part == 1) {
			t.Fatalf("photo changed at part %d", part)
		}
	}
	if _, err = db.Media(ctx, 1, "media.remove", req, "phone"); err == nil {
		t.Fatal("phone deleted a photo")
	}
	for _, want := range []bool{true, false} {
		got, err := db.Media(ctx, 1, "media.remove", req, "")
		if err != nil || got.(map[string]bool)["removed"] != want {
			t.Fatal(got, err)
		}
	}
	if status, err := db.Media(ctx, 1, "media.usage", nil, ""); err != nil || status != (AppMediaUsage{Limit: appMediaQuota}) {
		t.Fatal(status, err)
	}
}

func TestAppMediaValidationAndCleanup(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	db := photoDB(t, dir)
	raw := base64.StdEncoding.EncodeToString(photoFixture(t, 2))
	for _, req := range []*AppMediaRequest{
		{MIME: "image/jpeg", Final: true, Chunk: raw},
		{MIME: "image/png", Final: true, Chunk: "SGVsbG8="},
		{MIME: "image/png", Final: true, Chunk: raw + "\n"},
		{MIME: "image/png", Final: true, Chunk: strings.Repeat("A", appMediaChunk*4/3+4)},
		{MIME: "image/png", Final: true, Chunk: raw, Part: appMediaFileLimit/appMediaChunk + 1},
		{MIME: "image/png", Chunk: raw},
	} {
		if _, err := db.Media(ctx, 1, "media.put", req, ""); !errors.Is(err, errMediaInput) {
			t.Fatal("unexpected invalid input result", err)
		}
	}
	for _, method := range []string{"media.get", "media.remove"} {
		if _, err := db.Media(ctx, 1, method, &AppMediaRequest{ID: "../data.sqlite"}, ""); !errors.Is(err, errMediaInput) {
			t.Fatal("accepted path", err)
		}
	}
	if _, err := db.Media(ctx, 1, "media.put", &AppMediaRequest{MIME: "image/png", Chunk: strings.Repeat("A", appMediaChunk*4/3)}, ""); err != nil {
		t.Fatal(err)
	}
	db.Invalidate()
	if _, err := db.Media(ctx, 1, "media.usage", nil, ""); !errors.Is(err, ErrAppGeneration) {
		t.Fatal(err)
	}
	root := filepath.Join(dir, "photos")
	if entries, err := os.ReadDir(root); err != nil || len(entries) != 0 {
		t.Fatal("discard partial uploads", entries, err)
	}
	full := filepath.Join(root, strings.Repeat("f", 64))
	if err := os.WriteFile(full, nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Truncate(full, appMediaQuota); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Media(ctx, 2, "media.put", &AppMediaRequest{MIME: "image/png", Final: true, Chunk: raw}, ""); err == nil || !strings.Contains(err.Error(), "storage full") {
		t.Fatal("ignored quota", err)
	}
}

func TestAppMediaCleanupOnlyRemovesUnfinishedFiles(t *testing.T) {
	dir := t.TempDir()
	photos := filepath.Join(dir, "photos")
	if err := os.MkdirAll(filepath.Join(photos, ".upload-folder"), 0700); err != nil {
		t.Fatal(err)
	}
	saved := strings.Repeat("e", 64)
	for _, name := range []string{saved, ".upload-stale", "other"} {
		if err := os.WriteFile(filepath.Join(photos, name), nil, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(saved, filepath.Join(photos, ".upload-link")); err != nil {
		t.Fatal(err)
	}
	photoDB(t, dir)
	if _, err := os.Lstat(filepath.Join(photos, ".upload-stale")); !os.IsNotExist(err) {
		t.Fatal("unfinished photo survived restart", err)
	}
	for _, name := range []string{saved, ".upload-folder", ".upload-link", "other"} {
		if _, err := os.Lstat(filepath.Join(photos, name)); err != nil {
			t.Fatal(err)
		}
	}
}

func TestAppMediaRejectsSymlinkDirectory(t *testing.T) {
	dir, other := t.TempDir(), t.TempDir()
	if err := os.Symlink(other, filepath.Join(dir, "photos")); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(other, ".upload-test")
	if err := os.WriteFile(path, nil, 0600); err != nil {
		t.Fatal(err)
	}
	db := photoDB(t, dir)
	if _, err := db.Media(t.Context(), 1, "media.usage", nil, ""); !errors.Is(err, errMediaStorage) {
		t.Fatal("followed directory link", err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatal("cleaned another directory", err)
	}
}

func TestAppMediaBelongsToTheInstalledCopy(t *testing.T) {
	store, err := OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	row := recoveryCopy(t, store)
	db, err := store.Database(row.ID, row.Generation, false)
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewGray(image.Rect(0, 0, 12, 24)), nil); err != nil {
		t.Fatal(err)
	}
	write := &AppMediaRequest{MIME: "image/jpeg", Final: true, Chunk: base64.StdEncoding.EncodeToString(buf.Bytes())}
	if _, err := db.Media(t.Context(), row.Generation, "media.put", write, ""); err != nil {
		t.Fatal(err)
	}
	sizes, err := store.BrowserStorage(row.ID)
	if err != nil || sizes.Photos != int64(buf.Len()) {
		t.Fatal(sizes, err)
	}
	sqlite, err := store.Snapshot(t.Context(), row.ID)
	if err != nil || bytes.Contains(sqlite, buf.Bytes()) {
		t.Fatal("SQLite export should contain only database records", err)
	}
	if err := store.Delete(row.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Media(t.Context(), row.Generation, "media.put", write, ""); !errors.Is(err, ErrAppGeneration) {
		t.Fatal("write survived deletion", err)
	}
	if _, err := os.Stat(db.directory); !os.IsNotExist(err) {
		t.Fatal("photo directory survived deletion", err)
	}
}
