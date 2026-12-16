package phone

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
)

// Optional, Mac-specific packaging pin. Never accept a path or filename from
// a phone or from the installed Mini App. Generic Cove ships without a pin.
var stepsDigest string

func stepsShortcut() ([]byte, error) {
	executable, err := os.Executable()
	if err != nil || stepsDigest == "" {
		return nil, errInvalid
	}
	return readPinnedSteps(filepath.Dir(executable), stepsDigest)
}

func readPinnedSteps(root, digest string) ([]byte, error) {
	path := filepath.Join(root, "Shortcuts", "Morsel Sync Steps.shortcut")
	info, err := os.Lstat(path)
	const limit = 128 << 10
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 || info.Size() > limit {
		return nil, errInvalid
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, errInvalid
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	hash := sha256.Sum256(data)
	if err != nil || len(data) > limit || hex.EncodeToString(hash[:]) != digest {
		return nil, errInvalid
	}
	return data, nil
}
