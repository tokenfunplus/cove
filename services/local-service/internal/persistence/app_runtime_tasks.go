package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
)

// AppRuntimeTasks adapts Chat's existing model lifecycle to the developer runtime
// without creating legacy DSL instances or modifying the core database schema.
// The embedded core store supplies ordinary Chat/settings operations. Task state
// is host-owned in a separate database, never in an App's SQL database.
type AppRuntimeTasks struct {
	*SQLiteStore
	tasks *sql.DB
}

func OpenAppRuntimeTasks(core *SQLiteStore, path string) (*AppRuntimeTasks, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS app_runtime_tasks (
 instance TEXT NOT NULL,id TEXT NOT NULL,fingerprint TEXT NOT NULL,
 request TEXT NOT NULL,state TEXT NOT NULL,result TEXT NOT NULL DEFAULT '',
 snapshot TEXT NOT NULL DEFAULT '',verification TEXT NOT NULL DEFAULT '',receipt TEXT NOT NULL DEFAULT '',
 detail TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 PRIMARY KEY(instance,id));
 UPDATE app_runtime_tasks SET state='failed',detail='The preview stopped before completion.' WHERE state='running';`)
	if err != nil {
		db.Close()
		return nil, err
	}
	store := &AppRuntimeTasks{SQLiteStore: core, tasks: db}
	if err := store.PruneRuntimeTasks(context.Background()); err != nil {
		db.Close()
		return nil, err
	}
	return store, nil
}

func (store *AppRuntimeTasks) CloseTasks() error { return store.tasks.Close() }
func runtimeOwner(instance string) bool {
	return instance == "preview" || strings.HasPrefix(instance, "browser:")
}
func (store *AppRuntimeTasks) BeginAppTask(ctx context.Context, instance, id, fingerprint, request string) error {
	if !runtimeOwner(instance) {
		return store.SQLiteStore.BeginAppTask(ctx, instance, id, fingerprint, request)
	}
	_, err := store.tasks.ExecContext(ctx, "INSERT INTO app_runtime_tasks(instance,id,fingerprint,request,state) VALUES(?,?,?,?,'running')", instance, id, fingerprint, request)
	return err
}
func (store *AppRuntimeTasks) FinishAppTask(ctx context.Context, instance, id, state, result, detail string) error {
	if !runtimeOwner(instance) {
		return store.SQLiteStore.FinishAppTask(ctx, instance, id, state, result, detail)
	}
	return store.writeRuntimeTask(ctx, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, "UPDATE app_runtime_tasks SET state=?,result=?,detail=?,created_at=unixepoch() WHERE instance=? AND id=? AND state='running'", state, result, detail, instance, id)
		return err
	})
}
func (store *AppRuntimeTasks) FindAppTask(ctx context.Context, instance, id string) (AppTask, bool, error) {
	if !runtimeOwner(instance) {
		return store.SQLiteStore.FindAppTask(ctx, instance, id)
	}
	var task AppTask
	var snapshot, verification string
	err := store.tasks.QueryRowContext(ctx, "SELECT id,fingerprint,state,result,detail,snapshot,verification FROM app_runtime_tasks WHERE instance=? AND id=?", instance, id).Scan(&task.ID, &task.Fingerprint, &task.State, &task.Result, &task.Error, &snapshot, &verification)
	if err == nil && snapshot != "" {
		task.Browser = true
		err = json.Unmarshal([]byte(snapshot), &task.Snapshot)
	}
	if err == nil && verification != "" {
		err = json.Unmarshal([]byte(verification), &task.Verification)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return AppTask{}, false, nil
	}
	return task, err == nil, err
}

func (store *AppRuntimeTasks) BeginBrowserAppTask(ctx context.Context, instance, id, fingerprint, request string, snapshot ProviderSnapshot) error {
	if !runtimeOwner(instance) {
		return store.SQLiteStore.BeginBrowserAppTask(ctx, instance, id, fingerprint, request, snapshot)
	}
	raw, err := json.Marshal(snapshot)
	if err != nil {
		return err
	}
	_, err = store.tasks.ExecContext(ctx, "INSERT INTO app_runtime_tasks(instance,id,fingerprint,request,state,snapshot) VALUES(?,?,?,?,'running',?)", instance, id, fingerprint, request, string(raw))
	return err
}
func (store *AppRuntimeTasks) FinishBrowserAppTask(ctx context.Context, instance, id, state, result, detail string, verification GenerationVerification, receipt string) error {
	if !runtimeOwner(instance) {
		return store.SQLiteStore.FinishBrowserAppTask(ctx, instance, id, state, result, detail, verification, receipt)
	}
	raw, err := json.Marshal(verification)
	if err != nil {
		return err
	}
	return store.writeRuntimeTask(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, "UPDATE app_runtime_tasks SET state=?,result=?,detail=?,verification=?,receipt=?,created_at=unixepoch() WHERE instance=? AND id=? AND state='running'", state, result, detail, string(raw), receipt, instance, id)
		if err != nil {
			return err
		}
		count, err := res.RowsAffected()
		if err == nil && count == 0 {
			return sql.ErrNoRows
		}
		return err
	})
}
func (store *AppRuntimeTasks) AppBrowserSettlement(ctx context.Context, instance, id, receipt string) (bool, error) {
	if !runtimeOwner(instance) {
		return store.SQLiteStore.AppBrowserSettlement(ctx, instance, id, receipt)
	}
	var found int
	err := store.tasks.QueryRowContext(ctx, "SELECT 1 FROM app_runtime_tasks WHERE instance=? AND id=? AND receipt=? AND state IN ('completed','failed')", instance, id, receipt).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// ListRuntimeTasks returns host-owned outcomes so closing an App never makes a
// completed or paid result disappear from the owner's recovery interface.
func (store *AppRuntimeTasks) ListRuntimeTasks(ctx context.Context, instance string) ([]AppTask, error) {
	rows, err := store.tasks.QueryContext(ctx, "SELECT id FROM app_runtime_tasks WHERE instance=? ORDER BY (state='running') DESC,created_at DESC,rowid DESC LIMIT 31", instance)
	if err != nil {
		return nil, err
	}
	ids := []string{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	out := []AppTask{}
	for _, id := range ids {
		task, found, err := store.FindAppTask(ctx, instance, id)
		if err != nil {
			return nil, err
		}
		if found {
			out = append(out, task)
		}
	}
	return out, nil
}

// Retain the last 30 terminal results per copy for at most seven days. Running
// rows include pending settlements and are never compacted by retention.
const compactRuntimeTasks = `DELETE FROM app_runtime_tasks WHERE state!='running' AND
 (created_at < unixepoch()-7*86400 OR (instance,id) IN (
 SELECT instance,id FROM (SELECT instance,id,row_number() OVER
 (PARTITION BY instance ORDER BY created_at DESC,rowid DESC) AS position
 FROM app_runtime_tasks WHERE state!='running') WHERE position>30))`

func (store *AppRuntimeTasks) writeRuntimeTask(ctx context.Context, write func(*sql.Tx) error) error {
	tx, err := store.tasks.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = write(tx); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, compactRuntimeTasks); err != nil {
		return err
	}
	return tx.Commit()
}
func (store *AppRuntimeTasks) PruneRuntimeTasks(ctx context.Context) error {
	_, err := store.tasks.ExecContext(ctx, compactRuntimeTasks)
	return err
}
func (store *AppRuntimeTasks) DeleteRuntimeTasks(ctx context.Context, instance string) error {
	if !runtimeOwner(instance) {
		return errors.New("expected a browser runtime task owner")
	}
	_, err := store.tasks.ExecContext(ctx, "DELETE FROM app_runtime_tasks WHERE instance=?", instance)
	return err
}

// Startup reconciliation also removes records left by an older deletion path.
func (store *AppRuntimeTasks) DeleteOrphanRuntimeTasks(ctx context.Context, instances []BrowserInstance) error {
	keep := map[string]bool{}
	for _, instance := range instances {
		keep["browser:"+instance.ID] = true
	}
	rows, err := store.tasks.QueryContext(ctx, "SELECT DISTINCT instance FROM app_runtime_tasks WHERE instance LIKE 'browser:%'")
	if err != nil {
		return err
	}
	orphans := []string{}
	for rows.Next() {
		var owner string
		if err = rows.Scan(&owner); err != nil {
			rows.Close()
			return err
		}
		if !keep[owner] {
			orphans = append(orphans, owner)
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, owner := range orphans {
		if err = store.DeleteRuntimeTasks(ctx, owner); err != nil {
			return err
		}
	}
	return nil
}
