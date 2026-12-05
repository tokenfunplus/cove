package apprefs

import (
	"bytes"
	"encoding/base64"
	"errors"
	"image"
	_ "image/png"
	"strings"

	_ "golang.org/x/image/webp"
)

// Preview bytes stay local and have their own aggregate wire budget.
const MaxThumbnailURLs = 160 << 10

// Full visual pairs share this ceiling with any single thumbnails in the same result.
const MaxVisualURLs = 896 << 10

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

func (item Item) ValidateThumbnail() error {
	if len(item.Previews) > 2 || (len(item.Previews) > 0 && item.Thumbnail != "") {
		return errors.New("choose a thumbnail or up to two named visual previews")
	}
	selected := false
	labels := map[string]bool{}
	for _, preview := range item.Previews {
		if strings.TrimSpace(preview.Label) == "" || len(preview.Label) > 100 || labels[preview.Label] || (preview.Selected && selected) || preview.Image == "" {
			return errors.New("each visual preview needs a distinct label and image, with at most one selected")
		}
		labels[preview.Label] = true
		selected = selected || preview.Selected
		if err := validateLocalRaster(preview.Image); err != nil {
			return err
		}
	}
	if item.Thumbnail == "" {
		return nil
	}
	return validateLocalRaster(item.Thumbnail)
}

func validateLocalRaster(url string) error {
	const maxBytes = 48 << 10
	kind, payload, found := strings.Cut(url, ";base64,")
	invalid := errors.New("use a PNG or WebP thumbnail up to 48 KiB and 768 pixels per side")
	if !found || len(payload) > base64.StdEncoding.EncodedLen(maxBytes) {
		return invalid
	}
	if kind != "data:image/png" && kind != "data:image/webp" {
		return invalid
	}
	buf, err := base64.StdEncoding.Strict().DecodeString(payload)
	if err != nil || len(buf) > maxBytes || strings.ContainsAny(payload, "\r\n") {
		return invalid
	}
	size, format, err := image.DecodeConfig(bytes.NewReader(buf))
	if err != nil || kind != "data:image/"+format || size.Width < 1 || size.Height < 1 || size.Width > 768 || size.Height > 768 {
		return invalid
	}
	if _, _, err := image.Decode(bytes.NewReader(buf)); err != nil {
		return invalid
	}
	return nil
}

// Inkproof releases on older hosts stored the crop as a final, line-wrapped block.
// Interpret only these releases and leave ordinary text and saved files intact.
func (result Result) ReadLegacyThumbnails(publisher, app, version string) {
	if publisher != "cove" || app != "inkproof" || result.Items == nil {
		return
	}
	var maxURL int
	switch version {
	case "1.2.0", "1.3.0":
		maxURL = 3100
	case "1.4.0", "1.5.0":
		maxURL = 9200
	default:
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
		if len(candidate.Thumbnail) <= maxURL && candidate.ValidateThumbnail() == nil {
			item.Thumbnail = candidate.Thumbnail
			item.Content = item.Content[:at]
		}
	}
}
