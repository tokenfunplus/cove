package apprefs

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"strings"
	"testing"
)

func thumbnailPNG(t *testing.T, width int) string {
	t.Helper()
	var data bytes.Buffer
	if err := png.Encode(&data, image.NewGray(image.Rect(0, 0, width, 3))); err != nil {
		t.Fatal(err)
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(data.Bytes())
}

func TestThumbnailsAcceptOnlyBoundedLocalRasters(t *testing.T) {
	small := thumbnailPNG(t, 4)
	for _, item := range []Item{{}, {Thumbnail: small}} {
		if err := item.ValidateThumbnail(); err != nil {
			t.Fatal(err)
		}
	}
	for _, src := range []string{"https://example.test/image.png", "data:image/svg+xml;base64,PHN2Zz4=", thumbnailPNG(t, 257),
		strings.Replace(small, "image/png", "image/webp", 1), small[:len(small)-12], "data:image/png;base64," + strings.Repeat("AAAA", 1366)} {
		if (Item{Thumbnail: src}).ValidateThumbnail() == nil {
			t.Fatal("invalid thumbnail accepted")
		}
	}
}

func TestInkproofHistoricalRecordAndPlainText(t *testing.T) {
	src := thumbnailPNG(t, 4)
	_, data, _ := strings.Cut(src, ",")
	content := "Poster\nImage preview/1 (PNG)\n" + data[:72] + "\n" + data[72:]
	items := []Item{{Label: "Edition", Content: content}}
	ref := Reference{Publisher: "cove", App: "inkproof", Version: "1.3.0", Result: Result{Items: &items}}
	raw, err := json.Marshal(ref)
	if err != nil {
		t.Fatal(err)
	}
	var saved Reference
	if err = json.Unmarshal(raw, &saved); err != nil {
		t.Fatal(err)
	}
	got := (*saved.Result.Items)[0]
	if got.Content != "Poster" || got.Thumbnail != src || strings.Contains(saved.PublicText(), data[:72]) {
		t.Fatal("saved thumbnail was lost or appears in reference text")
	}
	for _, c := range []struct{ app, version, content string }{{"notes", "1.3.0", content}, {"inkproof", "1.4.0", content}, {"inkproof", "1.3.0", content + "\nMore text"}} {
		items[0] = Item{Label: "Note", Content: c.content}
		ref.Result.ReadLegacyThumbnails("cove", c.app, c.version)
		if items[0].Content != c.content || items[0].Thumbnail != "" {
			t.Fatal("ordinary text was changed")
		}
	}
}
