package appruntime

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"time"
)

func (host *Host) packageSnapshot() *Package {
	host.packageMu.RLock()
	defer host.packageMu.RUnlock()
	return host.Package
}

// Stat first, then read/validate files only after an edit. Invalid intermediate
// saves leave the last working preview intact and are retried on the next tick.
func sourceStamp(directory string) (string, error) {
	hash := sha256.New()
	err := filepath.WalkDir(directory, func(name string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		fmt.Fprintf(hash, "%s:%d:%d:%d\n", name, info.Size(), info.ModTime().UnixNano(), info.Mode())
		return nil
	})
	return fmt.Sprintf("%x", hash.Sum(nil)), err
}

func (host *Host) reloadSource(force bool) error {
	if host.sourceDirectory == "" {
		return nil
	}
	host.changes.Lock()
	defer host.changes.Unlock()
	stamp, err := sourceStamp(host.sourceDirectory)
	if err == nil && !force && stamp == host.sourceStamp {
		return nil
	}
	var pkg *Package
	if err == nil {
		pkg, err = LoadDirectory(host.sourceDirectory)
	}
	host.packageMu.Lock()
	defer host.packageMu.Unlock()
	if err == nil && (pkg.Manifest.App != host.Package.Manifest.App || pkg.Manifest.Publisher != host.Package.Manifest.Publisher) {
		err = errors.New("App identity changed; start a separate preview for this App")
	}
	if err != nil {
		host.reloadError = "Source reload failed: " + err.Error()
		return err
	}
	host.sourceStamp = stamp
	host.reloadError = ""
	if pkg.Digest() != host.Package.Digest() {
		// Keep the private resource prefix allowed by the preview document CSP.
		pkg.ResourceID = host.Package.ResourceID
		host.Database.Invalidate()
		host.Package = pkg
	}
	return nil
}

func (host *Host) watchSource(ctx context.Context) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			_ = host.reloadSource(false)
		}
	}
}
