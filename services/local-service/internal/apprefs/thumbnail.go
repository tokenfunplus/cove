package apprefs

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"image"
	_ "image/png"
	"strings"

	_ "golang.org/x/image/webp"
)

// Preview bytes stay local and have their own aggregate wire budget.
const MaxThumbnailURLs = 160 << 10

// Full visual pairs share this ceiling with any single thumbnails in the same result.
const MaxVisualURLs = 896 << 10
const MaxVisualPixels = 24 << 20

func (r Result) VisualBytes() (int, error) {
	size, thumbnails := 0, 0
	if r.Items != nil {
		for _, item := range *r.Items {
			thumbnails += len(item.Thumbnail)
			for _, preview := range item.Previews {
				size += len(preview.Image)
			}
		}
	}
	if thumbnails > MaxThumbnailURLs || thumbnails+size > MaxVisualURLs {
		return 0, errors.New("choose fewer records; saved images exceed their local preview budget")
	}
	return thumbnails + size, nil
}

// Check the entire result's declared dimensions before decoding any pixels.
func (r Result) ValidateVisuals() error {
	return r.validateVisuals(MaxVisualPixels)
}

func (r Result) validateVisuals(remaining int) error {
	if r.Items == nil {
		return nil
	}
	var rasters [][]byte
	add := func(url string, limits rasterLimits) error {
		data, pixels, err := rasterHeader(url, limits)
		if err != nil {
			return err
		}
		if pixels > remaining {
			return errors.New("choose fewer records; saved images exceed their combined pixel budget")
		}
		remaining -= pixels
		rasters = append(rasters, data)
		return nil
	}
	for _, item := range *r.Items {
		if len(item.Previews) > 2 || (len(item.Previews) > 0 && item.Thumbnail != "") {
			return errors.New("choose a thumbnail or up to two named visual previews")
		}
		if item.Thumbnail != "" {
			if err := add(item.Thumbnail, thumbnailLimits); err != nil {
				return err
			}
		}
		selected := false
		labels := map[string]bool{}
		for _, preview := range item.Previews {
			if strings.TrimSpace(preview.Label) == "" || len(preview.Label) > 100 || labels[preview.Label] || (preview.Selected && selected) {
				return errors.New("each visual preview needs a distinct label and image, with at most one selected")
			}
			labels[preview.Label] = true
			selected = selected || preview.Selected
			if err := add(preview.Image, previewLimits); err != nil {
				return err
			}
		}
	}
	for _, data := range rasters {
		if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
			return errors.New("invalid saved image")
		}
	}
	return nil
}

type rasterLimits struct {
	maxBytes int
	maxSide  int
}

var thumbnailLimits = rasterLimits{48 << 10, 768}
var previewLimits = rasterLimits{160 << 10, 2560}

func rasterHeader(url string, limits rasterLimits) ([]byte, int, error) {
	maxBytes := limits.maxBytes
	kind, payload, found := strings.Cut(url, ";base64,")
	invalid := fmt.Errorf("use a PNG or WebP up to %d KiB and %d pixels per side", maxBytes/1024, limits.maxSide)
	if !found || len(payload) > base64.StdEncoding.EncodedLen(maxBytes) || (kind != "data:image/png" && kind != "data:image/webp") || strings.ContainsAny(payload, "\r\n") {
		return nil, 0, invalid
	}
	buf, err := base64.StdEncoding.Strict().DecodeString(payload)
	if err != nil || len(buf) > maxBytes {
		return nil, 0, invalid
	}
	size, format, err := image.DecodeConfig(bytes.NewReader(buf))
	if err != nil || kind != "data:image/"+format || size.Width < 1 || size.Height < 1 || size.Width > limits.maxSide || size.Height > limits.maxSide {
		return nil, 0, invalid
	}
	return buf, size.Width * size.Height, nil
}

func legacyThumbnailLimit(publisher, app, version string) int {
	if publisher == "cove" && app == "inkproof" {
		switch version {
		case "1.2.0", "1.3.0":
			return 3100
		case "1.4.0", "1.5.0", "1.6.0":
			return 9200
		}
	}
	return 0
}

// HasLegacyThumbnail identifies snapshots whose extracted lines may still include a crop.
func (r Reference) HasLegacyThumbnail() bool {
	if legacyThumbnailLimit(r.Publisher, r.App, r.Version) != 0 && r.Result.Items != nil {
		for _, item := range *r.Result.Items {
			if item.Thumbnail != "" {
				return true
			}
		}
	}
	return false
}

// Inkproof releases on older hosts stored the crop as a final, line-wrapped block.
// Interpret only these releases and leave ordinary text and saved files intact.
func (result Result) ReadLegacyThumbnails(publisher, app, version string) {
	maxURL := legacyThumbnailLimit(publisher, app, version)
	if maxURL == 0 || result.Items == nil {
		return
	}
	for i := range *result.Items {
		item := &(*result.Items)[i]
		if item.Thumbnail != "" || len(item.Previews) > 0 {
			continue
		}
		at := strings.LastIndex(item.Content, "\nImage preview/1 (")
		if at <= 0 {
			continue
		}
		header, data, ok := strings.Cut(item.Content[at+1:], "\n")
		if !ok || len(data) > maxURL+maxURL/72+1 {
			continue
		}
		var mime string
		switch header {
		case "Image preview/1 (WebP)":
			mime = "image/webp"
		case "Image preview/1 (PNG)":
			mime = "image/png"
		default:
			continue
		}
		candidate := Item{Thumbnail: "data:" + mime + ";base64," + strings.ReplaceAll(data, "\n", "")}
		if _, _, err := rasterHeader(candidate.Thumbnail, thumbnailLimits); len(candidate.Thumbnail) <= maxURL && err == nil {
			item.Thumbnail = candidate.Thumbnail
			item.Content = item.Content[:at]
		}
	}
}
