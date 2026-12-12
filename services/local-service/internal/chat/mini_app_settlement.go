package chat

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

// There is at most one unsaved result. App model admission stops until its owner
// saves it, while ordinary conversations can continue using the released slot.
var ErrAppTaskSavePending = errors.New("a Mini App result is waiting to be saved; retry saving it before starting another app model task")

type appTaskSettlement struct {
	instance, id, state, result, detail string
	verification                        *persistence.GenerationVerification
	receipt                             string
	fingerprint                         string
}

type durableRuntimeTaskStore interface {
	StageRuntimeSettlement(context.Context, persistence.RuntimeSettlement) error
	RetryRuntimeSettlement(context.Context, string, string) error
	DiscardRuntimeSettlement(context.Context, string, string) error
}

func runtimeTaskOwner(instance string) bool {
	return instance == "preview" || strings.HasPrefix(instance, "browser:")
}
func stageRuntimeSettlement(ctx context.Context, store AppTaskStore, saved appTaskSettlement) error {
	if !runtimeTaskOwner(saved.instance) {
		return nil
	}
	if durable, ok := store.(durableRuntimeTaskStore); ok {
		return durable.StageRuntimeSettlement(ctx, persistence.RuntimeSettlement{Instance: saved.instance, ID: saved.id, Fingerprint: saved.fingerprint, State: saved.state, Result: saved.result, Detail: saved.detail, Verification: saved.verification, Receipt: saved.receipt})
	}
	return nil
}

const appTaskSaveTimeout = 3 * time.Second

func finishAppTaskWithRetry(ctx context.Context, store AppTaskStore, saved appTaskSettlement) error {
	var err error
	for attempt := 0; attempt < 3; attempt++ {
		if err = ctx.Err(); err != nil {
			return err
		}
		if saved.verification != nil {
			browser, ok := store.(browserAppStore)
			if !ok {
				return ErrAppBrowserModel
			}
			if accepted, checkErr := browser.AppBrowserSettlement(ctx, saved.instance, saved.id, saved.receipt); checkErr == nil && accepted {
				return nil
			}
			err = browser.FinishBrowserAppTask(ctx, saved.instance, saved.id, saved.state, saved.result, saved.detail, *saved.verification, saved.receipt)
			if err != nil {
				if accepted, checkErr := browser.AppBrowserSettlement(ctx, saved.instance, saved.id, saved.receipt); checkErr == nil && accepted {
					return nil
				}
			}
		} else {
			err = store.FinishAppTask(ctx, saved.instance, saved.id, saved.state, saved.result, saved.detail)
		}
		if err == nil {
			return nil
		}
		if attempt == 2 {
			break
		}
		timer := time.NewTimer(time.Duration(attempt+1) * 50 * time.Millisecond)
		select {
		case <-timer.C:
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		}
	}
	return err
}

// The worker lock is held until the terminal state is saved or its exact frozen
// result has a live pending owner. Never replay inference to recover a DB write.
func (s *Service) settleAppTaskLocked(store AppTaskStore, saved appTaskSettlement) error {
	ctx, cancel := context.WithTimeout(context.Background(), appTaskSaveTimeout)
	defer cancel()
	// A private write-ahead record survives SQLite lock failures and restart.
	// If both staging and the final write fail, the projection stays explicitly
	// memory-only and never acknowledges durability.
	_ = stageRuntimeSettlement(ctx, store, saved)
	if err := finishAppTaskWithRetry(ctx, store, saved); err != nil {
		s.appTask.pending = &saved
		return err
	}
	return nil
}

func (s *Service) hasPendingAppTaskSave() bool {
	s.appTask.Lock()
	defer s.appTask.Unlock()
	return s.appTask.pending != nil
}

// BrowserTaskCounts projects the same pending settlement as task details, without
// reading the task input or result. Synchronize with the worker so the library
// does not count a temporary journal entry as a failed save.
func (s *Service) BrowserTaskCounts(ctx context.Context) (map[string]persistence.BrowserTaskCounts, error) {
	store, ok := s.store.(interface {
		BrowserTaskCounts(context.Context, string, string) (map[string]persistence.BrowserTaskCounts, error)
	})
	if !ok {
		return nil, errors.New("model tasks unavailable")
	}
	s.appTask.Lock()
	defer s.appTask.Unlock()
	if pending := s.appTask.pending; pending != nil {
		return store.BrowserTaskCounts(ctx, pending.instance, pending.id)
	}
	return store.BrowserTaskCounts(ctx, "", "")
}

// ProjectAppTask is called only after the API checks the stored task's ordinary
// visibility. Pending output is labelled durable only when the runtime store
// confirms its private journal; memory-only fallback remains explicitly labelled.
func (s *Service) ProjectAppTask(instance string, task persistence.AppTask) persistence.AppTask {
	s.appTask.Lock()
	defer s.appTask.Unlock()
	return s.projectAppTaskLocked(instance, task)
}

// ReadAppTask reads an authorized task after any in-flight settlement, so a
// temporary write-ahead record does not appear to be a failed save.
func (s *Service) ReadAppTask(ctx context.Context, instance, id string) (persistence.AppTask, bool, error) {
	store, ok := s.store.(AppTaskStore)
	if !ok {
		return persistence.AppTask{}, false, errors.New("model tasks unavailable")
	}
	return s.findProjectedAppTask(ctx, store, instance, id)
}

// Replay and observation read the durable state and pending projection under
// the same lock used by the worker to stage and commit a settlement.
func (s *Service) findProjectedAppTask(ctx context.Context, store AppTaskStore, instance, id string) (persistence.AppTask, bool, error) {
	s.appTask.Lock()
	defer s.appTask.Unlock()
	task, found, err := store.FindAppTask(ctx, instance, id)
	return s.projectAppTaskLocked(instance, task), found, err
}

func (s *Service) projectAppTaskLocked(instance string, task persistence.AppTask) persistence.AppTask {
	pending := s.appTask.pending
	if pending == nil || pending.instance != instance || pending.id != task.ID {
		return task
	}
	durable := task.PendingSave
	task.State = "save_failed"
	task.Result = pending.result
	task.Verification = pending.verification
	task.PendingSave = true
	task.Error = "Cove could not save this task. Its final state and any result are only in memory. Retry saving before restarting Cove; the model will not run again."
	if durable {
		task.Error = "Cove retained this result locally, but its final database write is pending. Retry saving; the model will not run again."
	}
	return task
}

// RetryAppTaskSave is an owner-requested retry of a previous settlement. It
// neither reads new app data nor invokes a provider and is idempotent once saved.
func (s *Service) RetryAppTaskSave(ctx context.Context, instance, id string) error {
	store, ok := s.store.(AppTaskStore)
	if !ok {
		return ErrAppTaskConflict
	}
	s.appTask.Lock()
	defer s.appTask.Unlock()
	pending := s.appTask.pending
	if pending == nil || pending.instance != instance || pending.id != id {
		if durable, ok := store.(durableRuntimeTaskStore); ok && runtimeTaskOwner(instance) {
			return durable.RetryRuntimeSettlement(ctx, instance, id)
		}
		task, found, err := store.FindAppTask(ctx, instance, id)
		if err != nil {
			return err
		}
		if !found || task.State == "running" {
			return ErrAppTaskConflict
		}
		return nil
	}
	if _, found, err := store.FindAppTask(ctx, instance, id); err != nil {
		return err
	} else if !found {
		s.appTask.pending = nil
		return ErrAppTaskConflict
	}
	bounded, cancel := context.WithTimeout(ctx, appTaskSaveTimeout)
	defer cancel()
	if err := finishAppTaskWithRetry(bounded, store, *pending); err != nil {
		return ErrAppTaskSavePending
	}
	s.appTask.pending = nil
	return nil
}

// DiscardAppTaskResult drops only an explicitly selected unsaved output. The
// cancellation must be durable before admission is released; a saved result is
// never replaced, even if an earlier save lost its acknowledgment.
func (s *Service) DiscardAppTaskResult(ctx context.Context, instance, id string) error {
	store, ok := s.store.(AppTaskStore)
	if !ok {
		return ErrAppTaskConflict
	}
	s.appTask.Lock()
	defer s.appTask.Unlock()
	pending := s.appTask.pending
	task, found, err := store.FindAppTask(ctx, instance, id)
	if err != nil {
		return err
	}
	if !found {
		return ErrAppTaskConflict
	}
	if pending == nil || pending.instance != instance || pending.id != id {
		if durable, ok := store.(durableRuntimeTaskStore); ok && runtimeTaskOwner(instance) && task.PendingSave {
			return durable.DiscardRuntimeSettlement(ctx, instance, id)
		}
		if task.State == "cancelled" {
			return nil
		}
		return ErrAppTaskConflict
	}
	if task.State != "running" && !task.PendingSave {
		// A terminal write may have committed before the connection failed.
		s.appTask.pending = nil
		return nil
	}
	bounded, cancel := context.WithTimeout(ctx, appTaskSaveTimeout)
	defer cancel()
	discarded := appTaskSettlement{instance: instance, id: id, fingerprint: task.Fingerprint, state: "cancelled", detail: "The owner discarded this unsaved result."}
	if runtimeTaskOwner(instance) {
		// Once explicitly discarded, retries must settle cancellation just as a
		// restart replays it. Never resurrect the previously completed output.
		s.appTask.pending = &discarded
	}
	if err := stageRuntimeSettlement(bounded, store, discarded); err != nil {
		return ErrAppTaskSavePending
	}
	if err := finishAppTaskWithRetry(bounded, store, discarded); err != nil {
		return ErrAppTaskSavePending
	}
	s.appTask.pending = nil
	return nil
}

// Grant changes retain an already completed unsaved result. Explicit deletion
// releases its memory, and stopping or shutdown makes one bounded save attempt.
func (s *Service) flushPendingAppTaskOnStop(instance, id string) {
	store, ok := s.store.(AppTaskStore)
	if !ok {
		return
	}
	s.appTask.Lock()
	defer s.appTask.Unlock()
	pending := s.appTask.pending
	if pending == nil || instance != "" && pending.instance != instance || id != "" && pending.id != id {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), appTaskSaveTimeout)
	defer cancel()
	if _, found, err := store.FindAppTask(ctx, pending.instance, pending.id); err != nil {
		return
	} else if !found {
		s.appTask.pending = nil
		return
	}
	if finishAppTaskWithRetry(ctx, store, *pending) == nil {
		s.appTask.pending = nil
	}
}
