package persistence

import (
	"errors"
	"os"
	"path/filepath"
)

// ExtensionGrantFile contains a verifier and scope only, never a bearer token.
type ExtensionGrantFile struct{ Root string }

func (f ExtensionGrantFile) Load() ([]byte, error) {
	return os.ReadFile(filepath.Join(f.Root, "chrome-grant.json"))
}

func (f ExtensionGrantFile) Save(data []byte) error {
	path := filepath.Join(f.Root, "chrome-grant.json")
	if data == nil {
		err := os.Remove(path)
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	file, err := os.CreateTemp(f.Root, ".chrome-grant-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.Write(data)
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(file.Name(), path)
}
