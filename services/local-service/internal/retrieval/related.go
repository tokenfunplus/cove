package retrieval

import (
	"context"
	"errors"
)

// Similarities uses the same normalized vectors and inference gate as document search.
// The first text is the query. No text or vector is written to the document index.
func (s *Service) Similarities(ctx context.Context, texts []string) ([]float64, error) {
	if len(texts) < 2 || len(texts) > 65 {
		return nil, errors.New("invalid retrieval size")
	}
	scores := make([]float64, 0, len(texts)-1)
	err := s.Exclusive(ctx, func() error {
		var query []float32
		for len(texts) > 0 {
			n := min(16, len(texts))
			vectors, err := s.embed(ctx, texts[:n])
			if err != nil {
				return err
			}
			if len(vectors) != n {
				return errors.New("invalid embedding batch")
			}
			for _, v := range vectors {
				if len(v) == 0 {
					return errors.New("missing embedding")
				}
				if query == nil {
					query = v
					continue
				}
				if len(query) != len(v) {
					return errors.New("inconsistent dimensions")
				}
				var score float64
				for i, d := range v {
					score += float64(query[i]) * float64(d)
				}
				scores = append(scores, score)
			}
			texts = texts[n:]
		}
		return nil
	})
	return scores, err
}
