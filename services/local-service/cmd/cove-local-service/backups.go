package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/vault"
)

func announceUpgradeBackup() {
	// Keep stdout a single readiness record for existing integrations.
	if os.Getenv("COVE_REPORT_UPGRADE") == "1" {
		fmt.Fprintln(os.Stdout, `{"status":"preparing_backup"}`)
	}
}

func runBackupCommand(root string, list bool, restore string, out io.Writer) (result error) {
	volume, err := vault.Open(root, false)
	if err != nil {
		return err
	}
	defer func() { result = errors.Join(result, volume.Close()) }()
	store := persistence.BackupStore{Directory: volume.Directory}
	var item persistence.Backup
	var items []persistence.Backup
	switch {
	case list:
		items, err = store.List()
	case restore != "":
		item, err = store.Restore(restore)
	default:
		item, err = store.Create()
	}
	if err != nil {
		// Never expose file paths, SQL errors, user text or credentials in
		// diagnostics returned to the Launcher or shell.
		return errors.New("check free space, data folder permissions and the selected backup")
	}
	if !list {
		items = []persistence.Backup{item}
	}
	return json.NewEncoder(out).Encode(items)
}
