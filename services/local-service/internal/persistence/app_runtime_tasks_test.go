package persistence

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAppRuntimeTasksRetainResultsAndRecoverInterruptedWork(t *testing.T) {
	core, err := OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	file := filepath.Join(t.TempDir(), "host-tasks.sqlite")
	tasks, err := OpenAppRuntimeTasks(core, file)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if err = tasks.BeginAppTask(ctx, "browser:one", "done", "fingerprint", "{}"); err != nil {
		t.Fatal(err)
	}
	if err = tasks.FinishAppTask(ctx, "browser:one", "done", "completed", "retained output", ""); err != nil {
		t.Fatal(err)
	}
	if err = tasks.BeginAppTask(ctx, "browser:two", "interrupted", "fingerprint", "{}"); err != nil {
		t.Fatal(err)
	}
	if _, found, err := tasks.FindAppTask(ctx, "browser:two", "done"); err != nil || found {
		t.Fatal("another instance read a retained task")
	}
	if err = tasks.CloseTasks(); err != nil {
		t.Fatal(err)
	}
	reopened, err := OpenAppRuntimeTasks(core, file)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.CloseTasks()
	saved, found, err := reopened.FindAppTask(ctx, "browser:one", "done")
	if err != nil || !found || saved.State != "completed" || saved.Result != "retained output" {
		t.Fatalf("completed output lost: %#v %v", saved, err)
	}
	stopped, found, err := reopened.FindAppTask(ctx, "browser:two", "interrupted")
	if err != nil || !found || stopped.State != "failed" {
		t.Fatalf("interrupted task not recovered: %#v %v", stopped, err)
	}
}

func TestRuntimeSettlementRejectsOversizeBeforeReplacingRetainedOutcome(t *testing.T) {
	core, err := OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	store, err := OpenAppRuntimeTasks(core, filepath.Join(t.TempDir(), "tasks.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.CloseTasks()
	value := RuntimeSettlement{Instance: "browser:one", ID: "pending", Fingerprint: "frozen", State: "completed", Result: "retained"}
	if err := store.StageRuntimeSettlement(t.Context(), value); err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(store.settlementPath(value.Instance, value.ID))
	if err != nil {
		t.Fatal(err)
	}
	value.Result = strings.Repeat("x", maxRuntimeSettlementBytes)
	if err := store.StageRuntimeSettlement(t.Context(), value); err == nil {
		t.Fatal("oversize record published")
	}
	after, err := os.ReadFile(store.settlementPath(value.Instance, value.ID))
	if err != nil || string(after) != string(before) {
		t.Fatal("retained journal changed", err)
	}
}

func TestRuntimeTaskRetentionProtectsRunningRowsAndOtherCopies(t *testing.T) {
	core, err := OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	store, err := OpenAppRuntimeTasks(core, filepath.Join(t.TempDir(), "tasks.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.CloseTasks()
	ctx := context.Background()
	for i := range 35 {
		id := fmt.Sprint(i)
		if err = store.BeginAppTask(ctx, "browser:one", id, "fingerprint", "{}"); err != nil {
			t.Fatal(err)
		}
		if err = store.FinishAppTask(ctx, "browser:one", id, "completed", "result", ""); err != nil {
			t.Fatal(err)
		}
	}
	if err = store.BeginAppTask(ctx, "browser:one", "running", "fingerprint", "{}"); err != nil {
		t.Fatal(err)
	}
	if err = store.BeginAppTask(ctx, "browser:two", "other", "fingerprint", "{}"); err != nil {
		t.Fatal(err)
	}
	var count int
	store.tasks.QueryRow("SELECT count(*) FROM app_runtime_tasks WHERE instance='browser:one' AND state!='running'").Scan(&count)
	if count != 30 {
		t.Fatalf("retained %d terminal tasks", count)
	}
	_, err = store.tasks.Exec("UPDATE app_runtime_tasks SET created_at=unixepoch()-8*86400")
	if err != nil {
		t.Fatal(err)
	}
	if err = store.PruneRuntimeTasks(ctx); err != nil {
		t.Fatal(err)
	}
	if _, found, err := store.FindAppTask(ctx, "browser:one", "running"); err != nil || !found {
		t.Fatal("running settlement was pruned", err)
	}
	store.tasks.QueryRow("SELECT count(*) FROM app_runtime_tasks WHERE state!='running'").Scan(&count)
	if count != 0 {
		t.Fatal("expired terminal rows retained")
	}
	if err = store.FinishAppTask(ctx, "browser:one", "running", "completed", "newly settled", ""); err != nil {
		t.Fatal(err)
	}
	if _, found, err := store.FindAppTask(ctx, "browser:one", "running"); err != nil || !found {
		t.Fatal("newly settled result expired based on admission time", err)
	}
	if err = store.DeleteRuntimeTasks(ctx, "browser:one"); err != nil {
		t.Fatal(err)
	}
	if _, found, err := store.FindAppTask(ctx, "browser:one", "running"); err != nil || found {
		t.Fatal("deleted task retained")
	}
	if _, found, err := store.FindAppTask(ctx, "browser:two", "other"); err != nil || !found {
		t.Fatal("another copy was deleted")
	}
}

func TestRuntimeTaskStartupReconciliationOnlyRemovesMissingCopies(t *testing.T) {
	core, err := OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	store, err := OpenAppRuntimeTasks(core, filepath.Join(t.TempDir(), "tasks.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.CloseTasks()
	ctx := context.Background()
	for _, owner := range []string{"browser:kept", "browser:deleted", "preview"} {
		if err := store.BeginAppTask(ctx, owner, "task", "fingerprint", "{}"); err != nil {
			t.Fatal(err)
		}
	}
	if err := store.DeleteOrphanRuntimeTasks(ctx, []BrowserInstance{{ID: "kept"}}); err != nil {
		t.Fatal(err)
	}
	for _, owner := range []string{"browser:kept", "preview"} {
		if _, found, err := store.FindAppTask(ctx, owner, "task"); err != nil || !found {
			t.Fatalf("retained owner %s: %v", owner, err)
		}
	}
	if _, found, err := store.FindAppTask(ctx, "browser:deleted", "task"); err != nil || found {
		t.Fatalf("orphan survived: %v", err)
	}
}

func TestRuntimeBrowserSettlementJournalReplaysAndOrphansRemainDiscardable(t *testing.T) {
	core, err := OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	file := filepath.Join(t.TempDir(), "tasks.sqlite")
	store, err := OpenAppRuntimeTasks(core, file)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	snapshot := ProviderSnapshot{ProviderID: "test", ModelID: "model"}
	for _, id := range []string{"accepted", "orphan"} {
		if err := store.BeginBrowserAppTask(ctx, "browser:one", id, "frozen", "{}", snapshot); err != nil {
			t.Fatal(err)
		}
	}
	verified := GenerationVerification{Status: VerificationGateway}
	if err := store.StageRuntimeSettlement(ctx, RuntimeSettlement{Instance: "browser:one", ID: "accepted", Fingerprint: "frozen", State: "completed", Result: "Paid result", Verification: &verified, Receipt: "exact-receipt"}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.tasks.Exec("UPDATE app_runtime_tasks SET created_at=unixepoch()-8*86400"); err != nil {
		t.Fatal(err)
	}
	if err := store.CloseTasks(); err != nil {
		t.Fatal(err)
	}
	store, err = OpenAppRuntimeTasks(core, file)
	if err != nil {
		t.Fatal(err)
	}
	defer store.CloseTasks()
	task, found, err := store.FindAppTask(ctx, "browser:one", "accepted")
	if err != nil || !found || task.State != "completed" || task.Result != "Paid result" {
		t.Fatal("journal lost accepted result", task, err)
	}
	if accepted, err := store.AppBrowserSettlement(ctx, "browser:one", "accepted", "exact-receipt"); err != nil || !accepted {
		t.Fatal("exact receipt lost", err)
	}
	task, found, err = store.FindAppTask(ctx, "browser:one", "orphan")
	if err != nil || !found || !task.PendingSave || task.State != "save_failed" {
		t.Fatal("orphan was pruned or silently failed", task, err)
	}
	if err := store.RetryRuntimeSettlement(ctx, "browser:one", "orphan"); err == nil {
		t.Fatal("missing output pretended saved")
	}
	if err := store.DiscardRuntimeSettlement(ctx, "browser:one", "orphan"); err != nil {
		t.Fatal(err)
	}
	task, _, err = store.FindAppTask(ctx, "browser:one", "orphan")
	if err != nil || task.State != "cancelled" || task.PendingSave {
		t.Fatal("discard not durable", task, err)
	}
}

func TestRuntimeReadsHideExpiredTerminalResultsWithoutPruningPending(t *testing.T) {
	core, err := OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer core.Close()
	store, err := OpenAppRuntimeTasks(core, filepath.Join(t.TempDir(), "tasks.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.CloseTasks()
	for _, id := range []string{"expired", "pending"} {
		if err := store.BeginAppTask(t.Context(), "browser:one", id, "frozen", "{}"); err != nil {
			t.Fatal(err)
		}
	}
	if err := store.FinishAppTask(t.Context(), "browser:one", "expired", "completed", "old", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := store.tasks.Exec("UPDATE app_runtime_tasks SET created_at=unixepoch()-8*86400"); err != nil {
		t.Fatal(err)
	}
	if _, found, err := store.FindAppTask(t.Context(), "browser:one", "expired"); err != nil || found {
		t.Fatal("expired task readable", err)
	}
	rows, err := store.ListRuntimeTasks(t.Context(), "browser:one")
	if err != nil || len(rows) != 1 || rows[0].ID != "pending" {
		t.Fatal("read retention pruned pending work", rows, err)
	}
}
