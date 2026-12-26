// Package vault keeps Cove's SQLite files, journals and Browser App stores on
// a macOS encrypted volume. Ordinary startup never initiates a migration.
package vault

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"golang.org/x/sys/unix"
)

const service = "io.github.tokenfunplus.cove.data-volume"
const imageName = "CoveData.sparsebundle"
const mountName = ".cove-volume"
const identityName = ".cove-vault"
const verified = ".verified"

// The list deliberately excludes downloaded models, launch state and exports.
var names = persistence.ProtectedStoreNames()

type Volume struct {
	Directory string
	lock      *os.File
	mounted   string
}

func (v *Volume) Close() error {
	var err error
	if v.mounted != "" {
		err = disk("", "detach", v.mounted, "-quiet")
	}
	return errors.Join(err, v.lock.Close())
}

func disk(key string, args ...string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, "/usr/bin/hdiutil", args...)
	if key != "" {
		cmd.Stdin = strings.NewReader(key)
	}
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("Cove encrypted volume %s failed (%w): %s", args[0], err, strings.TrimSpace(string(out)))
	}
	return nil
}

func Open(root string, enable bool) (*Volume, error) {
	store := credentials.NewKeychainStore(service)
	defer store.ClearCache()
	return open(root, enable, store)
}
func open(root string, enable bool, keys credentials.SecretStore) (*Volume, error) {
	if err := os.MkdirAll(root, 0700); err != nil {
		return nil, err
	}
	f, err := os.Open(root)
	if err != nil {
		return nil, err
	}
	v := &Volume{Directory: root, lock: f}
	success := false
	defer func() {
		if !success {
			_ = v.Close()
		}
	}()
	// SQLite alone cannot coordinate a restore of the registry, photos,
	// privacy policy and multiple independent databases as one unit.
	if err := unix.Flock(int(f.Fd()), unix.LOCK_EX|unix.LOCK_NB); err != nil {
		return nil, errors.New("this data folder is in use. Quit other Cove services and retry")
	}
	marker := filepath.Join(root, identityName)
	image := filepath.Join(root, imageName)
	mount := filepath.Join(root, mountName)
	raw, err := os.ReadFile(marker)
	fresh := errors.Is(err, fs.ErrNotExist)
	if err != nil && !fresh {
		return nil, err
	}
	if fresh {
		for _, path := range []string{image, mount, marker} {
			if _, e := os.Lstat(path); !errors.Is(e, fs.ErrNotExist) {
				return nil, errors.New("incomplete vault metadata, restore the original Cove directory")
			}
		}
		if !enable {
			success = true
			return v, nil
		}
	}
	if runtime.GOOS != "darwin" {
		return nil, errors.New("Cove encrypted volumes require macOS")
	}
	ctx := context.Background()
	id := string(raw)
	if fresh {
		id = uuid.NewString()
		var entropy [32]byte
		if _, err = rand.Read(entropy[:]); err != nil {
			return nil, err
		}
		if err = keys.ReplaceAfterValidation(ctx, id, 0, credentials.Secret{Value: hex.EncodeToString(entropy[:])}); err != nil {
			return nil, errors.New("cannot save encrypted volume key in Keychain")
		}
		if err = writeMarker(marker, id); err != nil {
			return nil, err
		}
	}
	if uuid.Validate(id) != nil {
		return nil, errors.New("invalid encrypted volume identifier")
	}
	secret, err := keys.Get(ctx, id)
	if err != nil || len(secret.Value) != 64 {
		return nil, errors.New("encrypted volume key unavailable, unlock the original Keychain")
	}
	if _, err = os.Lstat(image); errors.Is(err, fs.ErrNotExist) && fresh {
		if err = disk(secret.Value, "create", "-quiet", "-type", "SPARSEBUNDLE", "-size", "128g", "-fs", "APFS", "-volname", "Cove Data", "-encryption", "AES-256", "-stdinpass", "-nospotlight", image); err != nil {
			return nil, err
		}
	} else if err != nil {
		return nil, errors.New("missing encrypted volume, restore from backup")
	}
	if err = os.Mkdir(mount, 0700); err != nil && !errors.Is(err, fs.ErrExist) {
		return nil, err
	}
	info, err := os.Lstat(mount)
	if err != nil || !info.IsDir() {
		return nil, errors.New("invalid encrypted volume mount point")
	}
	if err = disk(secret.Value, "attach", "-quiet", "-nobrowse", "-noautoopen", "-owners", "on", "-stdinpass", "-mountpoint", mount, image); err != nil {
		return nil, err
	}
	v.mounted = mount
	v.Directory = filepath.Join(mount, "Data")
	ready := filepath.Join(mount, verified)
	proof, err := os.ReadFile(ready)
	if fresh {
		if err = os.Mkdir(v.Directory, 0700); err != nil {
			return nil, err
		}
		if err = copyFiles(root, v.Directory); err != nil {
			return nil, err
		}
		if err = verifyFiles(root, v.Directory); err != nil {
			return nil, err
		}
		if err = writeMarker(ready, id); err != nil {
			return nil, err
		}
		if err = disk("", "detach", mount, "-quiet"); err != nil {
			return nil, err
		}
		v.mounted = ""
		if err = disk(secret.Value, "attach", "-quiet", "-nobrowse", "-noautoopen", "-owners", "on", "-stdinpass", "-mountpoint", mount, image); err != nil {
			return nil, err
		}
		v.mounted = mount
		proof, err = os.ReadFile(ready)
	}
	if err != nil || string(proof) != id {
		return nil, errors.New("vault migration did not finish, restore the stopped-service backup")
	}
	if fi, e := os.Lstat(v.Directory); e != nil || !fi.IsDir() {
		return nil, errors.New("missing encrypted data directory")
	}
	// An interrupted cleanup may leave originals. Never choose a plaintext copy
	// automatically or delete a conflicting copy written by another build.
	if err = retireOriginals(root, v.Directory, enable); err != nil {
		return nil, err
	}
	success = true
	return v, nil
}

func writeMarker(path, id string) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	_, e := f.WriteString(id)
	return errors.Join(e, f.Sync(), f.Close())
}

func visit(root string, fn func(string, fs.DirEntry) error) error {
	for _, name := range names {
		p := filepath.Join(root, name)
		if _, err := os.Lstat(p); errors.Is(err, fs.ErrNotExist) {
			continue
		} else if err != nil {
			return err
		}
		if err := filepath.WalkDir(p, func(path string, entry fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if !entry.IsDir() && !entry.Type().IsRegular() {
				return errors.New("unsupported file type in Cove data")
			}
			rel, err := filepath.Rel(root, path)
			if err != nil {
				return err
			}
			return fn(rel, entry)
		}); err != nil {
			return err
		}
	}
	return nil
}

func copyFiles(root, dst string) error {
	return visit(root, func(rel string, d fs.DirEntry) error {
		target := filepath.Join(dst, rel)
		if d.IsDir() {
			return os.Mkdir(target, 0700)
		}
		in, err := os.Open(filepath.Join(root, rel))
		if err != nil {
			return err
		}
		defer in.Close()
		out, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return err
		}
		_, err = io.Copy(out, in)
		return errors.Join(err, out.Sync(), out.Close())
	})
}

func digest(path string) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	h := sha256.New()
	_, err = io.Copy(h, f)
	return h.Sum(nil), err
}
func verifyFiles(root, dst string) error {
	return visit(root, func(rel string, d fs.DirEntry) error {
		target := filepath.Join(dst, rel)
		fi, err := os.Lstat(target)
		if err != nil || fi.Mode().Type() != d.Type() {
			return errors.New("encrypted copy is incomplete")
		}
		if d.IsDir() {
			return nil
		}
		a, err := digest(filepath.Join(root, rel))
		if err != nil {
			return err
		}
		b, err := digest(target)
		if err != nil || !bytes.Equal(a, b) {
			return errors.New("encrypted copy differs, originals preserved")
		}
		return nil
	})
}

func retireOriginals(root, dst string, enable bool) error {
	var paths []string
	if err := visit(root, func(rel string, entry fs.DirEntry) error {
		if !enable {
			// Older protected installs could leave this empty directory
			// outside the image. WalkDir still rejects any files inside.
			if rel == "browser-app-tasks.sqlite.pending" && entry.IsDir() {
				return nil
			}
			return errors.New("plaintext files remain, review them before repeating -protect-data")
		}
		paths = append(paths, rel)
		return nil
	}); err != nil {
		return err
	}
	if len(paths) == 0 {
		return nil
	}
	if err := verifyFiles(root, dst); err != nil {
		return err
	}
	for i := len(paths) - 1; i >= 0; i-- {
		if err := os.Remove(filepath.Join(root, paths[i])); err != nil {
			return err
		}
	}
	return nil
}
