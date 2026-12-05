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

// Thumbnails are local display data. They still count toward all JSON size limits.
func (item Item) ValidateThumbnail() error {
	if item.Thumbnail == "" {
		return nil
	}
	const maxBytes = 4 << 10
	kind, payload, found := strings.Cut(item.Thumbnail, ";base64,")
	invalid := errors.New("use a PNG or WebP thumbnail up to 4 KiB and 256 pixels per side")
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
	if err != nil || kind != "data:image/"+format || size.Width < 1 || size.Height < 1 || size.Width > 256 || size.Height > 256 {
		return invalid
	}
	if _, _, err := image.Decode(bytes.NewReader(buf)); err != nil {
		return invalid
	}
	return nil
}

// Inkproof 1.2 and 1.3 stored the cropped photo as a final, line-wrapped block.
// Interpret only these releases and leave ordinary text and saved files intact.
func (result Result) ReadLegacyThumbnails(publisher, app, version string) {
	if publisher != "cove" || app != "inkproof" || (version != "1.2.0" && version != "1.3.0") || result.Items == nil {
		return
	}
	for i := range *result.Items {
		item := &(*result.Items)[i]
		if item.Thumbnail != "" {
			continue
		}
		at := strings.LastIndex(item.Content, "\nImage preview/1 (")
		if at <= 0 {
			continue
		}
		header, data, ok := strings.Cut(item.Content[at+1:], "\n")
		if !ok || len(data) > 3200 {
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
		if len(candidate.Thumbnail) <= 3100 && candidate.ValidateThumbnail() == nil {
			item.Thumbnail = candidate.Thumbnail
			item.Content = item.Content[:at]
		}
	}
}
