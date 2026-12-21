package chat

import (
	"context"
	"crypto/sha256"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/intent"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/retrieval"
)

// Cache only the last catalog, keyed by model and content. Neither queries
// nor text go into this cache. A new scope or changed App rebuilds missing rows.
type suggestionVectors struct {
	mu         sync.Mutex
	generation uint64
	rows       map[[32]byte][]float32
}

func (v *suggestionVectors) clear() {
	v.mu.Lock()
	defer v.mu.Unlock()
	v.rows = nil
	v.generation++
}

func (v *suggestionVectors) revision() uint64 {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.generation
}

func (s *Service) suggestionEmbedding() string {
	if s.localModels != nil && s.localModels.RuntimeReady() {
		for _, id := range []string{localmodels.MultilingualEmbeddingID, localmodels.EmbeddingID} {
			if s.localModels.Installed(id) {
				return id
			}
		}
	}
	return ""
}

func (s *Service) semanticScores(ctx context.Context, model, query string, catalog []intent.Candidate, revision uint64) map[string]float64 {
	if s.HasActiveGenerationBatch() {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	var scores map[string]float64
	// Coordinate with library deletion and embedding model removal.
	err := s.retrieval.Exclusive(ctx, func() error {
		if !s.localModels.Installed(model) {
			return errors.New("embedding model removed")
		}
		var err error
		scores, err = s.suggestions.vectors.score(ctx, s.localModels, model, query, catalog, revision)
		return err
	})
	if err != nil {
		return nil
	}
	return scores
}

type suggestionEmbedder interface {
	EmbedModel(context.Context, string, []string) ([][]float32, error)
}

func shortText(value string) string {
	runes := []rune(value)
	return string(runes[:min(320, len(runes))])
}

func (v *suggestionVectors) score(ctx context.Context, engine suggestionEmbedder, model, query string, catalog []intent.Candidate, revision uint64) (map[string]float64, error) {
	v.mu.Lock()
	generation, previous := v.generation, v.rows
	v.mu.Unlock()
	if generation != revision {
		return nil, errors.New("suggestions invalidated")
	}
	// A model ID has one pinned revision for this process. Reuse normalized
	// 512-dimensional vectors from the same worker as document search.
	texts := []string{retrieval.QueryText(model, shortText(query))}
	ids := make([][32]byte, len(catalog))
	for i, c := range catalog {
		text := c.Description
		if c.Kind != intent.Memory {
			text = c.Name + " " + text + " " + strings.Join(c.Examples, " ")
			if len(c.SuggestFor) != 0 {
				text += " " + strings.Join(c.SuggestFor, " ")
			}
		}
		text = shortText(text)
		id := sha256.Sum256([]byte(model + "\x00" + text))
		ids[i] = id
		if previous[id] == nil {
			texts = append(texts, text)
		}
	}
	var vectors [][]float32
	for len(texts) > 0 {
		n := min(16, len(texts))
		batch, err := engine.EmbedModel(ctx, model, texts[:n])
		if err != nil {
			return nil, err
		}
		if len(batch) != n {
			return nil, errors.New("invalid embedding batch")
		}
		for _, row := range batch {
			if len(row) != 512 {
				return nil, errors.New("invalid embedding size")
			}
		}
		vectors = append(vectors, batch...)
		texts = texts[n:]
	}
	q, vectors := vectors[0], vectors[1:]
	next := make(map[[32]byte][]float32, len(ids))
	scores := make(map[string]float64, len(ids))
	for i, c := range catalog {
		row := previous[ids[i]]
		if row == nil {
			row, vectors = vectors[0], vectors[1:]
		}
		next[ids[i]] = row
		var score float64
		for j, x := range row {
			score += float64(x) * float64(q[j])
		}
		scores[string(c.Kind)+":"+c.ID] = score
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	if generation != v.generation || ctx.Err() != nil {
		return nil, errors.New("suggestions invalidated")
	}
	v.rows = next
	return scores, nil
}
