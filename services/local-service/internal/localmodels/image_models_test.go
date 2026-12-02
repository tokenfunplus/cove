package localmodels

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestVisionInstallRequiresBothPinnedFiles(t *testing.T) {
	weights, projection := []byte("language fixture"), []byte("vision fixture")
	hash := func(data []byte) string { return fmt.Sprintf("%x", sha256.Sum256(data)) }
	model := smolVLM
	model.SHA256 = hash(weights)
	model.Bytes = int64(len(weights) + len(projection))
	model.Projector = &persistence.BundleArtifact{Filename: "projector.gguf", Bytes: int64(len(projection)), SHA256: hash(projection)}
	original := Registry
	Registry = []Model{model}
	t.Cleanup(func() { Registry = original })

	manager := New(t.TempDir(), "/bin/echo")
	defer manager.Close()
	if !manager.RuntimeReady() {
		t.Skip("native runtime unavailable")
	}
	contents := []byte("broken fixture")
	client := &http.Client{Transport: downloadTransport(func(r *http.Request) (*http.Response, error) {
		data := weights
		if strings.HasSuffix(r.URL.Path, "/"+model.Projector.Filename) {
			data = contents
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(data))}, nil
	})}
	ctx := t.Context()
	if err := manager.downloadWeights(ctx, model, client, nil); err == nil || manager.Installed(model.ID) || len(manager.Metadata()) != 0 {
		t.Fatal("incomplete vision bundle became available")
	}
	contents = projection
	if err := manager.downloadWeights(ctx, model, client, nil); err != nil {
		t.Fatal(err)
	}
	meta := manager.Metadata()
	if len(meta) != 1 || !slices.Contains(meta[0].Capabilities, "image_input") {
		t.Fatal("installed vision capability missing")
	}
	main, args, err := manager.workerWeights(ctx, model)
	if err != nil || filepath.Base(main) != model.Filename || len(args) != 2 || args[0] != "--mmproj" || filepath.Base(args[1]) != model.Projector.Filename {
		t.Fatal("incorrect vision worker arguments", err)
	}
	if err = os.WriteFile(args[1], bytes.Repeat([]byte("x"), len(projection)), 0600); err != nil {
		t.Fatal(err)
	}
	if _, _, err = manager.workerWeights(ctx, model); err == nil {
		t.Fatal("corrupt projector reached worker")
	}
	if err = manager.Remove(ctx, model.ID); err != nil || manager.Installed(model.ID) {
		t.Fatal("could not remove both vision files", err)
	}
}

func TestImageGenerationStopsAndReleasesInferenceLease(t *testing.T) {
	root := t.TempDir()
	manager := New(root, "unused")
	defer manager.Close()
	if !imagePlatformSupported() {
		t.Skip("image runtime unavailable")
	}
	model := sdTurbo
	weights := []byte("diffusion fixture")
	model.SHA256 = fmt.Sprintf("%x", sha256.Sum256(weights))
	model.Bytes = int64(len(weights))
	original := Registry
	Registry = append([]Model{model}, smolVLM)
	t.Cleanup(func() { Registry = original })
	if err := manager.files.Install(t.Context(), model.ID, model.SHA256, model.Bytes, bytes.NewReader(weights), nil); err != nil {
		t.Fatal(err)
	}
	manager.imageExecutable = filepath.Join(root, "worker")
	if err := os.WriteFile(manager.imageExecutable, []byte("#!/bin/sh\n/bin/cat >/dev/null\ntouch \"$1.started\"\nexec /bin/sleep 30\n"), 0700); err != nil {
		t.Fatal(err)
	}
	for _, input := range []struct{ id, prompt string }{{SmolVLMID, "draw"}, {SDTurboID, "  "}, {SDTurboID, strings.Repeat("a", 1001)}, {SDTurboID, "a\x00b"}} {
		if _, err := manager.GenerateImage(t.Context(), input.id, input.prompt); err == nil {
			t.Fatal("invalid image request accepted")
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan error, 1)
	go func() { _, err := manager.GenerateImage(ctx, model.ID, "draw"); done <- err }()
	started := manager.files.Path(model.ID, model.SHA256) + ".started"
	deadline := time.After(15 * time.Second)
	for {
		if _, err := os.Stat(started); err == nil {
			break
		}
		select {
		case err := <-done:
			t.Fatalf("worker exited before marking startup: %v", err)
		case <-deadline:
			t.Fatal("worker did not start")
		case <-time.After(time.Millisecond * 5):
		}
	}
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("worker ignored cancellation")
	}
	if err := manager.Remove(t.Context(), model.ID); err != nil {
		t.Fatal(err)
	}
}
