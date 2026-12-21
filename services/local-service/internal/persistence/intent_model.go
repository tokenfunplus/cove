package persistence

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"

	intent "github.com/tokenfunplus/cove-intent"
)

// IntentModelFile contains only a public model and its expected digest.
// Replace them as one file so a crash never pairs two different releases.
type IntentModelFile struct{ Root string }

func (s IntentModelFile) path() string { return filepath.Join(s.Root, "cove-intent.model") }

func (s IntentModelFile) Load() ([]byte, error) {
	f, err := os.Open(s.path())
	if err != nil {
		return nil, err
	}
	defer f.Close()
	const limit = intent.MaxModelBytes + 65
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil {
		return nil, err
	}
	hash, model, ok := bytes.Cut(data, []byte("\n"))
	if !ok || len(data) > limit || string(hash) != intent.Digest(model) {
		return nil, errors.New("invalid cached intent model")
	}
	return model, nil
}

func (s IntentModelFile) Save(ctx context.Context, model []byte) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := os.MkdirAll(s.Root, 0700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(s.Root, ".intent-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	if _, err = tmp.WriteString(intent.Digest(model) + "\n"); err != nil {
		return err
	}
	if _, err = tmp.Write(model); err != nil {
		return err
	}
	if err = tmp.Sync(); err != nil {
		return err
	}
	if err = tmp.Close(); err != nil {
		return err
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), s.path())
}

func (s IntentModelFile) Remove() error {
	err := os.Remove(s.path())
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
