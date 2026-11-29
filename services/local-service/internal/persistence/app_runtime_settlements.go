package persistence

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// RuntimeSettlement is a host-only write-ahead record. It contains no Provider
// credentials and never lives in the App's database or package.
type RuntimeSettlement struct {
	Instance     string                  `json:"instance"`
	ID           string                  `json:"id"`
	Fingerprint  string                  `json:"fingerprint"`
	State        string                  `json:"state"`
	Result       string                  `json:"result"`
	Detail       string                  `json:"detail"`
	Verification *GenerationVerification `json:"verification,omitempty"`
	Receipt      string                  `json:"receipt,omitempty"`
}

const interruptedBrowserTask = "Cove restarted before browser settlement. Retry saving a retained result, or explicitly discard this task; do not repeat inference."
const maxRuntimeSettlementBytes = 2 << 20

func (store *AppRuntimeTasks) settlementPath(instance, id string) string {
	sum := sha256.Sum256([]byte(instance + "\x00" + id))
	return filepath.Join(store.settlements, hex.EncodeToString(sum[:])+".json")
}
func readRuntimeSettlement(file string) (RuntimeSettlement, error) {
	var value RuntimeSettlement
	handle, err := os.Open(file)
	if err != nil {
		return value, err
	}
	defer handle.Close()
	raw, err := io.ReadAll(io.LimitReader(handle, maxRuntimeSettlementBytes+1))
	if err != nil {
		return value, err
	}
	if len(raw) > maxRuntimeSettlementBytes {
		return value, errors.New("invalid runtime settlement size")
	}
	if err = json.Unmarshal(raw, &value); err != nil {
		return value, err
	}
	if !runtimeOwner(value.Instance) || value.ID == "" || value.Fingerprint == "" {
		return value, errors.New("invalid runtime settlement identity")
	}
	return value, nil
}
func (store *AppRuntimeTasks) StageRuntimeSettlement(ctx context.Context, value RuntimeSettlement) error {
	if !runtimeOwner(value.Instance) {
		return errors.New("expected a browser runtime owner")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if value.Fingerprint == "" {
		var state string
		if err := store.tasks.QueryRowContext(ctx, "SELECT fingerprint,state FROM app_runtime_tasks WHERE instance=? AND id=?", value.Instance, value.ID).Scan(&value.Fingerprint, &state); err != nil {
			return err
		}
		if state != "running" {
			return nil
		}
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	if len(raw) > maxRuntimeSettlementBytes {
		return errors.New("runtime settlement exceeds size limit")
	}
	file, err := os.CreateTemp(store.settlements, ".pending-")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if _, err = file.Write(raw); err != nil {
		file.Close()
		return err
	}
	if err = file.Sync(); err != nil {
		file.Close()
		return err
	}
	if err = file.Close(); err != nil {
		return err
	}
	if err = os.Rename(file.Name(), store.settlementPath(value.Instance, value.ID)); err != nil {
		return err
	}
	directory, err := os.Open(store.settlements)
	if err != nil {
		return err
	}
	defer directory.Close()
	return directory.Sync()
}
func (store *AppRuntimeTasks) clearRuntimeSettlement(instance, id string) error {
	err := os.Remove(store.settlementPath(instance, id))
	if os.IsNotExist(err) {
		return nil
	}
	return err
}
func (store *AppRuntimeTasks) RetryRuntimeSettlement(ctx context.Context, instance, id string) error {
	value, err := readRuntimeSettlement(store.settlementPath(instance, id))
	if os.IsNotExist(err) {
		var state string
		if err := store.tasks.QueryRowContext(ctx, "SELECT state FROM app_runtime_tasks WHERE instance=? AND id=?", instance, id).Scan(&state); err != nil {
			return err
		}
		if state != "running" {
			return nil
		}
		return errors.New("No durable browser result is available. Keep any browser output, or explicitly discard this interrupted task; do not repeat inference blindly")
	}
	if err != nil {
		return err
	}
	if value.Instance != instance || value.ID != id {
		return errors.New("runtime settlement identity mismatch")
	}
	var fingerprint string
	if err := store.tasks.QueryRowContext(ctx, "SELECT fingerprint FROM app_runtime_tasks WHERE instance=? AND id=?", instance, id).Scan(&fingerprint); err != nil {
		return err
	}
	if value.Fingerprint != fingerprint {
		return errors.New("runtime settlement request changed")
	}
	if value.Verification != nil {
		return store.FinishBrowserAppTask(ctx, instance, id, value.State, value.Result, value.Detail, *value.Verification, value.Receipt)
	}
	return store.FinishAppTask(ctx, instance, id, value.State, value.Result, value.Detail)
}
func (store *AppRuntimeTasks) replayRuntimeSettlements(ctx context.Context) error {
	entries, err := os.ReadDir(store.settlements)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		value, err := readRuntimeSettlement(filepath.Join(store.settlements, entry.Name()))
		if err != nil {
			return err
		}
		if filepath.Base(store.settlementPath(value.Instance, value.ID)) != entry.Name() {
			return errors.New("invalid runtime settlement filename")
		}
		if err := store.RetryRuntimeSettlement(ctx, value.Instance, value.ID); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				if err := store.clearRuntimeSettlement(value.Instance, value.ID); err != nil {
					return err
				}
				continue
			}
			return err
		}
	}
	return nil
}
func (store *AppRuntimeTasks) DiscardRuntimeSettlement(ctx context.Context, instance, id string) error {
	value := RuntimeSettlement{Instance: instance, ID: id, State: "cancelled", Detail: "The owner discarded this interrupted result."}
	if err := store.StageRuntimeSettlement(ctx, value); err != nil {
		return err
	}
	return store.FinishAppTask(ctx, instance, id, value.State, "", value.Detail)
}
