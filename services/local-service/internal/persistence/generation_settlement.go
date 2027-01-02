package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

type GenerationWriter interface {
	CompleteGeneration(context.Context, CompleteGenerationInput) error
	TerminateGeneration(context.Context, TerminateGenerationInput) error
	StageGenerationSettlement(context.Context, GenerationSettlement) error
	ClearGenerationSettlement(string) error
}

// GenerationSettlement contains the final ordinary Provider outcome. It
// deliberately carries no prompt, credentials, session or live stream state.
type GenerationSettlement struct {
	GenerationID string             `json:"generation_id"`
	State        GenerationState    `json:"state"`
	Body         string             `json:"body,omitempty"`
	Reasoning    string             `json:"reasoning,omitempty"`
	Metrics      *GenerationMetrics `json:"metrics,omitempty"`
	ErrorCode    string             `json:"error_code,omitempty"`
	ErrorMessage string             `json:"error_message,omitempty"`
}

// Save uses the same idempotent transactions both live and during recovery.
func (v GenerationSettlement) Save(ctx context.Context, w GenerationWriter) error {
	if v.State == GenerationCompleted {
		return w.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: v.GenerationID, Body: v.Body, Reasoning: v.Reasoning, Metrics: v.Metrics.forSettlement()})
	}
	return w.TerminateGeneration(ctx, TerminateGenerationInput{GenerationID: v.GenerationID, State: v.State, ErrorCode: v.ErrorCode, ErrorMessage: v.ErrorMessage})
}

func (s *SQLiteStore) settlementFile(id string) (string, error) {
	parsed, err := uuid.Parse(id)
	if err != nil || parsed.String() != id {
		return "", errors.New("invalid generation settlement identity")
	}
	return filepath.Join(s.pendingGenerations, id+".json"), nil
}

// A single byte may expand to six bytes when JSON escapes control characters.
const maxGenerationSettlementBytes = 6*provider.MaxCompletionBytes + 4096

func (s *SQLiteStore) StageGenerationSettlement(ctx context.Context, v GenerationSettlement) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if s.pendingGenerations == "" {
		return errors.New("generation journal requires a file database")
	}
	path, err := s.settlementFile(v.GenerationID)
	if err != nil {
		return err
	}
	dir := s.pendingGenerations
	if err = os.Mkdir(dir, 0700); err != nil && !os.IsExist(err) {
		return err
	}
	if err = checkSettlementDirectory(dir); err != nil {
		return err
	}
	v.Metrics = v.Metrics.forSettlement()
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	if len(data) > maxGenerationSettlementBytes {
		return errors.New("generation settlement exceeds size limit")
	}
	if err = writePrivateFile(path, ".writing-*", data); err != nil {
		return err
	}
	return syncDirectory(filepath.Dir(dir))
}

func checkSettlementDirectory(dir string) error {
	info, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	if !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return errors.New("generation journal requires a private directory")
	}
	return nil
}

func (s *SQLiteStore) ClearGenerationSettlement(id string) error {
	if s.pendingGenerations == "" {
		return nil
	}
	path, err := s.settlementFile(id)
	if err != nil {
		return err
	}
	// A failed stage can leave no file at all, e.g. when directory
	// permissions prevented creation. That must not stall a later commit.
	if _, err = os.Lstat(path); os.IsNotExist(err) {
		return nil
	} else if err != nil {
		// A regular file at the directory path prevented staging any entry.
		if info, statErr := os.Lstat(s.pendingGenerations); statErr == nil && info.Mode().IsRegular() {
			return nil
		}
		return err
	}
	if err = checkSettlementDirectory(s.pendingGenerations); err != nil {
		return err
	}
	if err = os.Remove(path); err != nil && !os.IsNotExist(err) {
		return err
	}
	return syncDirectory(s.pendingGenerations)
}

// Called before interrupted generations are failed, while the service is
// offline. A committed SQLite outcome always wins over an older journal entry.
func (s *SQLiteStore) replayGenerationSettlements(ctx context.Context) error {
	dir := s.pendingGenerations
	if dir == "" {
		return nil
	}
	if err := checkSettlementDirectory(dir); os.IsNotExist(err) {
		return nil
	} else if err != nil {
		return err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if err := ctx.Err(); err != nil {
			return err
		}
		info, err := entry.Info()
		if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 {
			return errors.New("invalid generation journal file")
		}
		name := entry.Name()
		if strings.HasPrefix(name, ".writing-") {
			if err := os.Remove(filepath.Join(dir, name)); err != nil {
				return err
			}
			continue
		}
		id := strings.TrimSuffix(name, ".json")
		path, err := s.settlementFile(id)
		if err != nil || filepath.Base(path) != name || info.Size() > maxGenerationSettlementBytes {
			return errors.New("invalid generation journal entry")
		}
		g, err := s.GetGeneration(ctx, id)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if err == nil && !isTerminalGenerationState(g.State) {
			if g.Snapshot.IsNearAI() || g.State != GenerationPending && g.State != GenerationStreaming {
				return errors.New("unexpected generation settlement owner")
			}
			data, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			var value GenerationSettlement
			if json.Unmarshal(data, &value) != nil || value.GenerationID != id || len(value.Body)+len(value.Reasoning) > provider.MaxCompletionBytes {
				return errors.New("invalid generation settlement")
			}
			if err := value.Save(ctx, s); err != nil {
				return err
			}
		}
		if err := s.ClearGenerationSettlement(id); err != nil {
			return err
		}
	}
	return nil
}
