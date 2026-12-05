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
	for _, item := range []Item{{}, {Thumbnail: small}, {Thumbnail: thumbnailPNG(t, 768)}} {
		if err := (Result{Items: &[]Item{item}}).ValidateVisuals(); err != nil {
			t.Fatal(err)
		}
	}
	for _, src := range []string{"https://example.test/image.png", "data:image/svg+xml;base64,PHN2Zz4=", thumbnailPNG(t, 769),
		strings.Replace(small, "image/png", "image/webp", 1), small[:len(small)-12], "data:image/png;base64," + strings.Repeat("AAAA", (48<<10)/3+1)} {
		if (Result{Items: &[]Item{{Thumbnail: src}}}).ValidateVisuals() == nil {
			t.Fatal("invalid thumbnail accepted")
		}
	}
}

func TestNamedPreviewsHaveSeparateRetinaLimits(t *testing.T) {
	valid := thumbnailPNG(t, previewLimits.maxSide)
	item := Item{Previews: []Preview{{Label: "Day", Image: valid}}}
	result := Result{Items: &[]Item{item}}
	if err := result.ValidateVisuals(); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{thumbnailPNG(t, previewLimits.maxSide+1), "data:image/png;base64," + strings.Repeat("AAAA", previewLimits.maxBytes/3+2)} {
		(*result.Items)[0].Previews[0].Image = invalid
		if result.ValidateVisuals() == nil {
			t.Fatal("oversized named preview accepted")
		}
	}
	if (Result{Items: &[]Item{{Thumbnail: valid}}}).ValidateVisuals() == nil {
		t.Fatal("named preview limit applied to a single thumbnail")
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
	for _, c := range []struct{ app, version, content string }{{"notes", "1.3.0", content}, {"inkproof", "2.0.0", content}, {"inkproof", "1.3.0", content + "\nMore text"}} {
		items[0] = Item{Label: "Note", Content: c.content}
		ref.Result.ReadLegacyThumbnails("cove", c.app, c.version)
		if items[0].Content != c.content || items[0].Thumbnail != "" {
			t.Fatal("ordinary text was changed")
		}
	}
}

func TestReferenceBudgetsKeepPhotoBytesOutOfText(t *testing.T) {
	img := image.NewGray(image.Rect(0, 0, 520, 64))
	// Deterministic high-frequency detail produces a valid PNG above 16 KiB.
	state := uint32(91)
	for i := range img.Pix {
		state = state*1664525 + 1013904223
		img.Pix[i] = byte(state >> 24)
	}
	var file bytes.Buffer
	if err := png.Encode(&file, img); err != nil {
		t.Fatal(err)
	}
	photo := Item{Label: "Coffee", Content: "Amber", Thumbnail: "data:image/png;base64," + base64.StdEncoding.EncodeToString(file.Bytes())}
	items := []Item{photo}
	ref := Reference{Format: "cove.app-context/1", Instance: "12345678-1234-1234-1234-123456789abc", Release: strings.Repeat("a", 48), Name: "Studio", Publisher: "cove", App: "studio", Version: "1.0.0", CapturedAt: "2026-12-05T00:00:00Z", Result: Result{Items: &items}}
	raw, err := json.Marshal(ref)
	if err != nil {
		t.Fatal(err)
	}
	saved, err := Parse(raw)
	if err != nil || (*saved.Result.Items)[0].Thumbnail != photo.Thumbnail || strings.Contains(saved.PublicText(), "base64") {
		t.Fatalf("reviewed photo did not round trip: %v", err)
	}
	items[0].Content = strings.Repeat("x", 16<<10)
	if ref.Validate() == nil {
		t.Fatal("oversize reference text was accepted")
	}
	items = []Item{photo, photo, photo, photo}
	if ref.Validate() == nil {
		t.Fatal("oversize image collection was accepted")
	}
}

func TestReviewedVisualPairIsBoundedAndOmittedFromProviderText(t *testing.T) {
	a := Preview{Label: "Proof A", Image: thumbnailPNG(t, 20)}
	b := Preview{Label: "Proof B", Image: thumbnailPNG(t, 10), Selected: true}
	item := Item{Label: "Ink study", Content: "Amber", Previews: []Preview{a, b}}
	ref := Reference{Format: "cove.app-context/1", Instance: "12345678-1234-1234-1234-123456789abc",
		Release: strings.Repeat("a", 48), Name: "Studio", Publisher: "cove", App: "studio", Version: "1.0.0",
		CapturedAt: "2026-12-05T00:00:00Z", Result: Result{Items: &[]Item{item}}}
	raw, err := json.Marshal(ref)
	if err != nil {
		t.Fatal(err)
	}
	saved, err := Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	views := (*saved.Result.Items)[0].Previews
	visualBytes, err := saved.Result.VisualBytes()
	if err != nil {
		t.Fatal(err)
	}
	if len(views) != 2 || views[0] != a || views[1] != b || visualBytes != len(a.Image)+len(b.Image) {
		t.Fatal("snapshot lost a visual variant or counted the wrong byte budget")
	}
	if text := saved.PublicText(); strings.Contains(text, "base64") || !strings.Contains(text, "Amber") {
		t.Fatal("unexpected provider text")
	}
	for _, bad := range []Item{
		{Previews: []Preview{a, a}}, {Previews: []Preview{a, b, a}}, {Thumbnail: a.Image, Previews: []Preview{b}},
		{Previews: []Preview{{Label: "A", Image: "https://example.test/photo"}}},
		{Previews: []Preview{b, {Label: "C", Image: a.Image, Selected: true}}},
	} {
		if (Result{Items: &[]Item{bad}}).ValidateVisuals() == nil {
			t.Fatal("invalid visual pair accepted")
		}
	}
}

func TestThumbnailAndPairedPreviewsShareDecodedPixelBudget(t *testing.T) {
	src := thumbnailPNG(t, 4) // 4 by 3
	r := Result{Items: &[]Item{{Thumbnail: src}, {Previews: []Preview{{Label: "Day", Image: src}, {Label: "Night", Image: src}}}}}
	if err := r.validateVisuals(36); err != nil {
		t.Fatal(err)
	}
	if err := r.validateVisuals(35); err == nil || !strings.Contains(err.Error(), "pixel budget") {
		t.Fatalf("expected combined pixel limit: %v", err)
	}
}
