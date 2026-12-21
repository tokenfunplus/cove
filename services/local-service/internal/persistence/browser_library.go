package persistence

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

type BrowserStorage struct {
	Database int64 `json:"database"`
	Photos   int64 `json:"photos"`
	Backups  int64 `json:"backups"`
	Package  int64 `json:"package"`
}

// BrowserStorage is measured on demand. Package files may be shared between
// copies. Never open a database, follow symlinks or create a snapshot to count it.
func (store *BrowserApps) BrowserStorage(id string) (BrowserStorage, error) {
	var result BrowserStorage
	row, err := store.Instance(id)
	if err != nil {
		return result, err
	}
	directory := filepath.Join(store.root, "instances", row.ID)
	entries, err := os.ReadDir(directory)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return result, errors.New("cannot measure app data")
	}
	for _, entry := range entries {
		info, err := entry.Info()
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return result, errors.New("cannot measure app data")
		}
		if info.IsDir() && entry.Name() == "photos" {
			usage, err := mediaUsage(filepath.Join(directory, entry.Name()))
			if err != nil && !errors.Is(err, fs.ErrNotExist) {
				return result, errors.New("cannot measure app photos")
			}
			result.Photos = usage.Used
		}
		if !info.Mode().IsRegular() {
			continue
		}
		if strings.HasPrefix(entry.Name(), "data.sqlite") {
			result.Database += info.Size()
		} else if strings.HasSuffix(entry.Name(), ".sqlite") {
			result.Backups += info.Size()
		}
	}
	release, err := store.ReleaseDirectory(row.ReleaseID)
	if err != nil {
		return result, err
	}
	err = filepath.WalkDir(release, func(_ string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.Type().IsRegular() {
			return nil
		}
		info, err := d.Info()
		if err == nil {
			result.Package += info.Size()
		}
		return err
	})
	if err != nil {
		return result, errors.New("cannot measure app package")
	}
	return result, nil
}

type BrowserTaskCounts struct {
	Background int `json:"background"`
	Waiting    int `json:"waiting"`
}

// BrowserTaskCounts reads only task status. Chat may supply an active settlement
// to count as waiting even if its journal write or commit acknowledgment failed.
func (store *AppRuntimeTasks) BrowserTaskCounts(ctx context.Context, pendingOwner, pendingID string) (map[string]BrowserTaskCounts, error) {
	rows, err := store.tasks.QueryContext(ctx, `SELECT instance,id,detail=? FROM app_runtime_tasks
 WHERE instance GLOB 'browser:*'
 AND (state='running' OR (instance=? AND id=? AND created_at>=unixepoch()-7*86400))`,
		interruptedBrowserTask, pendingOwner, pendingID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	counts := make(map[string]BrowserTaskCounts)
	for rows.Next() {
		var owner, id string
		var interrupted bool
		if err := rows.Scan(&owner, &id, &interrupted); err != nil {
			return nil, err
		}
		copyID := strings.TrimPrefix(owner, "browser:")
		count := counts[copyID]
		_, err := os.Stat(store.settlementPath(owner, id))
		if (owner == pendingOwner && id == pendingID) || interrupted || !errors.Is(err, fs.ErrNotExist) {
			count.Waiting++
		} else {
			count.Background++
		}
		counts[copyID] = count
	}
	return counts, rows.Err()
}
