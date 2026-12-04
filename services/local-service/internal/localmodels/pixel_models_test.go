package localmodels

import (
	"bytes"
	"fmt"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// Point COVE_TEST_PIXEL_ASSETS at verified upstream downloads laid out as
// <model ID>/<bundle filename>. Exercise the installer and worker offline.
func TestPixelModelAcceptance(t *testing.T) {
	assets := os.Getenv("COVE_TEST_PIXEL_ASSETS")
	if assets == "" {
		t.Skip("set COVE_TEST_PIXEL_ASSETS to run real sprite inference")
	}
	root := t.TempDir()
	t.Setenv("COVE_DATA_DIR", root)
	manager := New(root, "unused")
	defer manager.Close()
	for _, tc := range []struct {
		model  Model
		prompt string
		side   int
	}{
		{miniPixel, "red potion bottle", 16},
		{ubaNova, "a wooden house with a red roof", 32},
		{pixel32, "\u7ea2\u8272\u836f\u6c34\u74f6", 32},
	} {
		t.Run(tc.model.ID, func(t *testing.T) {
			manager.client = &http.Client{Transport: downloadTransport(func(request *http.Request) (*http.Response, error) {
				for _, asset := range tc.model.processing {
					if asset.url == request.URL.String() {
						f, err := os.Open(filepath.Join(assets, tc.model.ID, asset.Filename))
						if err != nil {
							return nil, err
						}
						return &http.Response{StatusCode: 200, Body: f}, nil
					}
				}
				return nil, fmt.Errorf("unregistered artifact")
			})}
			if err := manager.Install(tc.model.ID); err != nil {
				t.Fatal(err)
			}
			manager.mu.Lock()
			done := manager.jobs[tc.model.ID].done
			manager.mu.Unlock()
			select {
			case <-done:
			case <-time.After(time.Minute):
				t.Fatal("installation timed out")
			}
			if !manager.Installed(tc.model.ID) {
				t.Fatal("verified bundle was not installed")
			}
			data, err := manager.GenerateImage(t.Context(), tc.model.ID, tc.prompt)
			if err != nil {
				t.Fatal(err)
			}
			img, err := png.Decode(bytes.NewReader(data))
			if err != nil {
				t.Fatal(err)
			}
			if img.Bounds().Dx() != tc.side || img.Bounds().Dy() != tc.side {
				t.Fatal("wrong native resolution")
			}
			var foreground, transparent bool
			for y := range tc.side {
				for x := range tc.side {
					_, _, _, a := img.At(x, y).RGBA()
					foreground = foreground || a == 0xffff
					transparent = transparent || a == 0
				}
			}
			if !foreground || !transparent {
				t.Fatal("expected visible pixels and a transparent background")
			}
			if err := manager.Remove(t.Context(), tc.model.ID); err != nil || manager.Installed(tc.model.ID) {
				t.Fatal("bundle removal failed", err)
			}
		})
	}
}
