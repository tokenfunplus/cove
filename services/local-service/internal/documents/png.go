package documents

import (
	"bytes"
	"context"
	"image/png"
	"path"
	"strings"
)

type ImageDimensions struct {
	Width  int `json:"width"`
	Height int `json:"height"`
}

func IsPNGName(name string) bool {
	return strings.EqualFold(path.Ext(strings.TrimSpace(name)), ".png")
}

// Decode one bounded image at a time, including when several panels request previews.
var pngDecoder = make(chan struct{}, 1)

func ParsePNG(ctx context.Context, input Input) (Prepared, error) {
	snapshot, err := inputSnapshot(ctx, input)
	if err != nil {
		return Prepared{}, err
	}
	config, err := png.DecodeConfig(bytes.NewReader(input.Data))
	if err != nil {
		return Prepared{}, invalid("Choose a valid PNG image.")
	}
	if config.Width > 8192 || config.Height > 8192 || int64(config.Width)*int64(config.Height) > 16*1024*1024 {
		return Prepared{}, invalid("PNG images must fit within 8,192 pixels per side and 16 megapixels in total.")
	}
	select {
	case pngDecoder <- struct{}{}:
		defer func() { <-pngDecoder }()
	case <-ctx.Done():
		return Prepared{}, ctx.Err()
	}
	reader := bytes.NewReader(input.Data)
	if _, err = png.Decode(reader); err != nil || reader.Len() != 0 {
		return Prepared{}, invalid("The PNG image is incomplete or invalid.")
	}
	snapshot.MediaType, snapshot.ExtractionVersion = "image/png", "cove-png-v1"
	snapshot.Image = &ImageDimensions{Width: config.Width, Height: config.Height}
	snapshot.Sections = []Section{}
	return Prepared{Snapshot: snapshot, Data: bytes.Clone(input.Data)}, nil
}
