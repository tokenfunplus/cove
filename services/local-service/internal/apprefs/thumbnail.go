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

func (r Result) ThumbnailURLBytes() int {
	size := 0
	if r.Items != nil {
		for _, item := range *r.Items {
			size += len(item.Thumbnail)
		}
	}
	return size
}

func (item Item) ValidateThumbnail() error {
	if item.Thumbnail == "" {
		return nil
	}
	const maxBytes = 48 << 10
	kind, payload, found := strings.Cut(item.Thumbnail, ";base64,")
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
	case "1.4.0":
		maxURL = 9200
	default:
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
