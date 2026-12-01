package documents

import (
	"bytes"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/png"
	"testing"
)

func TestParsePNGValidatesBytesDimensionsAndOriginal(t *testing.T) {
	var file bytes.Buffer
	if err := png.Encode(&file, image.NewGray(image.Rect(0, 0, 2, 3))); err != nil {
		t.Fatal(err)
	}
	input := Input{Name: "Screenshot.png", Data: file.Bytes()}
	result, err := ParsePNG(t.Context(), input)
	if err != nil || result.Image == nil || *result.Image != (ImageDimensions{2, 3}) || result.MediaType != "image/png" || result.Sections == nil || len(result.Sections) != 0 {
		t.Fatal("invalid PNG metadata", err)
	}
	if _, err := Parse(t.Context(), input); !errors.Is(err, ErrInvalidDocument) {
		t.Fatal("text-only document parser accepted an image")
	}
	oversized := bytes.Clone(input.Data)
	binary.BigEndian.PutUint32(oversized[16:20], 8000)
	binary.BigEndian.PutUint32(oversized[20:24], 8000)
	binary.BigEndian.PutUint32(oversized[29:33], crc32.ChecksumIEEE(oversized[12:29]))
	for _, data := range [][]byte{[]byte("invalid"), input.Data[:33], input.Data[:len(input.Data)-5], append(bytes.Clone(input.Data), 0), oversized} {
		if _, err := ParsePNG(t.Context(), Input{Name: input.Name, Data: data}); !errors.Is(err, ErrInvalidDocument) {
			t.Fatal("invalid image was accepted", err)
		}
	}
	input.Data[0] = 0
	if result.Data[0] == 0 {
		t.Fatal("parsed original refers to the caller's mutable buffer")
	}
}
