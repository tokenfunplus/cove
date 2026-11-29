package main

import (
	"context"
	"path/filepath"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

// App storage is optional for ordinary Chat. Release partial handles on failure
// without deleting or resetting the files needed for a later recovery.
func openBrowserAppStores(core *persistence.SQLiteStore, directory string) (*persistence.BrowserApps, *persistence.AppRuntimeTasks, error) {
	apps, err := persistence.OpenBrowserApps(filepath.Join(directory, "browser-apps"))
	if err != nil {
		return nil, nil, err
	}
	tasks, err := persistence.OpenAppRuntimeTasks(core, filepath.Join(directory, "browser-app-tasks.sqlite"))
	if err != nil {
		apps.Close()
		return nil, nil, err
	}
	if err := tasks.DeleteOrphanRuntimeTasks(context.Background(), apps.List()); err != nil {
		tasks.CloseTasks()
		apps.Close()
		return nil, nil, err
	}
	return apps, tasks, nil
}
