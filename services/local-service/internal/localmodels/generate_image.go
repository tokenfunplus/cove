package localmodels

import (
	"bytes"
	"context"
	"errors"
	"image/png"
	"io"
	"os/exec"
	"strings"
	"time"
	"unicode/utf8"
)

// GenerateImage runs one model on the same cancelable lease used by local chat.
func (manager *Manager) GenerateImage(ctx context.Context, id, prompt string) ([]byte, error) {
	model, err := Lookup(id)
	if err != nil || model.Role != "text_to_image" {
		return nil, errors.New("Choose an installed text-to-image model.")
	}
	prompt = strings.TrimSpace(prompt)
	if prompt == "" || !utf8.ValidString(prompt) || utf8.RuneCountInString(prompt) > 1000 || strings.ContainsRune(prompt, 0) {
		return nil, errors.New("Enter an image description of up to 1,000 characters.")
	}
	if ready, _ := manager.runtimeFor(model); !ready {
		return nil, errors.New("The required local image runtime is unavailable on this Mac.")
	}
	timeout := 5 * time.Minute
	if model.ID == PixelPartyXLID {
		timeout = 9 * time.Minute
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	stop := context.AfterFunc(manager.lifetime, cancel)
	defer stop()
	if err := manager.acquire(ctx); err != nil {
		return nil, err
	}
	defer manager.release()
	executable, size := manager.imageExecutable, 512
	var path string
	if model.SpriteSize > 0 {
		executable, size = manager.pixelExecutable, model.SpriteSize
		if model.ID == PixelPartyXLID {
			executable = manager.imageExecutable
		}
		bundle := model.processingBundle()
		err = manager.bundles.Verify(ctx, bundle)
		path = manager.bundles.Path(bundle)
	} else {
		path, err = manager.files.Verify(ctx, id, model.SHA256, model.Bytes)
	}
	if err != nil {
		return nil, err
	}
	for workerID := range manager.workers {
		manager.stopWorker(workerID)
	}
	cmd := exec.CommandContext(ctx, executable, path, model.ID)
	cmd.Env = []string{"PATH=/usr/bin:/bin"}
	cmd.Stdin = strings.NewReader(prompt)
	pipe, err := cmd.StdoutPipe()
	if err != nil {
		return nil, errors.New("The local image worker is unavailable.")
	}
	if err = cmd.Start(); err != nil {
		return nil, errors.New("The local image worker could not start.")
	}
	const maxBytes = 2 << 20
	data, readErr := io.ReadAll(io.LimitReader(pipe, maxBytes+1))
	if readErr != nil || len(data) > maxBytes {
		_ = cmd.Process.Kill()
	}
	err = cmd.Wait()
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if err != nil || readErr != nil || len(data) > maxBytes {
		return nil, errors.New("Image generation failed. Check available memory and try again.")
	}
	config, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width != size || config.Height != size {
		return nil, errors.New("The local model returned an invalid image.")
	}
	if _, err = png.Decode(bytes.NewReader(data)); err != nil {
		return nil, errors.New("The local model returned an incomplete image.")
	}
	return data, nil
}
