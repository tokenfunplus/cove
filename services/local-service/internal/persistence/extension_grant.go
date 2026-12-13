package persistence

import (
	"errors"
	"os"
	"path/filepath"
	"syscall"
)

// ExtensionGrantFile contains a verifier and scope only, never a bearer token.
type ExtensionGrantFile struct{ Root string }

func (f ExtensionGrantFile) path() string {
	return filepath.Join(f.Root, "chrome-grant.json")
}

func (f ExtensionGrantFile) Load() ([]byte, error) {
	return os.ReadFile(f.path())
}

func (f ExtensionGrantFile) Save(data []byte) error {
	file, err := os.CreateTemp(f.Root, ".chrome-grant-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if err := writeGrant(file, data); err != nil {
		return err
	}
	return os.Rename(file.Name(), f.path())
}

func writeGrant(file *os.File, data []byte) error {
	_, err := file.Write(data)
	if err == nil {
		err = file.Sync()
	}
	return errors.Join(err, file.Close())
}

// Clear invalidates the file in place before unlinking it. This still works
// when the directory disallows deletion but the private file is writable.
// A partial write leaves an invalid record, never the original grant.
func (f ExtensionGrantFile) Clear(revoked []byte) error {
	path := f.path()
	var invalidateErr error
	if len(revoked) > 0 {
		file, err := os.OpenFile(path, os.O_WRONLY|os.O_TRUNC|syscall.O_NOFOLLOW, 0)
		if err == nil {
			err = writeGrant(file, revoked)
		}
		invalidateErr = err
	}
	// Removal alone is sufficient if the file was read-only.
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return errors.Join(invalidateErr, err)
	}
	return nil
}
