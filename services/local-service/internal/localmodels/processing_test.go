package localmodels

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/jpeg"
	"image/png"
	"testing"

	_ "golang.org/x/image/webp"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

func TestProcessingInputUsesFixedWorkerFilenames(t *testing.T) {
	pixel := image.NewRGBA(image.Rect(0, 0, 1, 1))
	var pngImage, jpegImage bytes.Buffer
	if err := png.Encode(&pngImage, pixel); err != nil {
		t.Fatal(err)
	}
	if err := jpeg.Encode(&jpegImage, pixel, nil); err != nil {
		t.Fatal(err)
	}
	tinyWebP, err := base64.StdEncoding.DecodeString("UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=")
	if err != nil {
		t.Fatal(err)
	}
	if _, format, err := image.DecodeConfig(bytes.NewReader(tinyWebP)); err != nil || format != "webp" {
		t.Fatalf("invalid WebP fixture: %s %v", format, err)
	}
	for _, tc := range []struct {
		role, name, want string
		data             []byte
	}{
		{"ocr", " scanned page.PDF ", "input.pdf", []byte("%PDF-1.7")},
		{"ocr", "screenshot.PNG", "input.png", pngImage.Bytes()},
		{"background_removal", "picture.jpeg", "input.jpg", jpegImage.Bytes()},
		{"background_removal", "renamed.jpg", "", tinyWebP},
		{"transcription", "recording.M4A", "input.m4a", []byte("audio")},
		{"transcription", "recording.txt", "", []byte("text")},
		{"ocr", "note.pdf", "", []byte("text")},
		{"background_removal", "page.pdf", "", []byte("%PDF-1.7")},
		{"ocr", "mislabeled.png", "", jpegImage.Bytes()},
	} {
		t.Run(tc.name, func(t *testing.T) {
			filename, err := processingInputFilename(tc.role, documents.Input{Name: tc.name, Data: tc.data}, "")
			if filename != tc.want || (err == nil) != (tc.want != "") {
				t.Fatalf("got filename %q and error %v, want filename %q", filename, err, tc.want)
			}
		})
	}
}
