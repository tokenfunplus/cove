package retrieval

import (
	"context"
	"testing"
)

type relatedEmbedder struct{ calls int }

func (e *relatedEmbedder) Installed(string) bool { return true }
func (e *relatedEmbedder) Embed(_ context.Context, texts []string) ([][]float32, error) {
	e.calls++
	out := make([][]float32, len(texts))
	for i, s := range texts {
		out[i] = []float32{0, 1}
		if s == "sea" || s == "water" {
			out[i] = []float32{1, 0}
		}
	}
	return out, nil
}
func TestRelatedScoresAreScopedAndBatched(t *testing.T) {
	engine := &relatedEmbedder{}
	s := New(nil, engine)
	texts := make([]string, 18)
	texts[0] = "sea"
	texts[17] = "water"
	scores, err := s.Similarities(context.Background(), texts)
	if err != nil || len(scores) != 17 || scores[0] != 0 || scores[16] != 1 || engine.calls != 2 {
		t.Fatal("incorrect semantic scores", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err = s.Similarities(ctx, texts); err == nil || engine.calls != 2 {
		t.Fatal("ignored cancellation")
	}
	if _, err = s.Similarities(context.Background(), make([]string, 66)); err == nil {
		t.Fatal("unbounded search")
	}
}
