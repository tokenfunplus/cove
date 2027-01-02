// Package studio ranks and verifies scoped, local search results.
package studio

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/searchworker"
)

type Query struct {
	Query     string `json:"query"`
	Archived  bool   `json:"archived"`
	ProjectID string `json:"project_id"`
	Source    string `json:"source"`
}

type Item struct {
	*StudioTiming
	Kind      string `json:"kind"`
	ID        string `json:"id"`
	ProjectID string `json:"project_id,omitempty"`
	Title     string `json:"title"`
	Excerpt   string `json:"excerpt,omitempty"`
	MessageID string `json:"message_id,omitempty"`
	Revision  int64  `json:"revision,omitempty"`
}

// A pointer distinguishes a recording's first interval (index and start
// may both be zero) from a result without a timeline.
type StudioTiming struct {
	SegmentIndex int     `json:"segment_index"`
	Start        float64 `json:"start"`
	End          float64 `json:"end"`
}

type Candidate struct {
	Item
	RankingTitle string
	Literal      bool
	UpdatedAt    int64
}

type Store interface {
	StudioCandidates(context.Context, Query, []string) ([]Candidate, error)
	CurrentStudioCandidates(context.Context, Query, []Candidate) ([]bool, error)
}

var ErrQuery = errors.New("invalid Studio search")

type Ranker interface {
	Terms(context.Context, string) ([]string, error)
	Lexical(context.Context, string, []string) ([]searchworker.Match, error)
}

type Service struct {
	store  Store
	ranker Ranker
}

// New always requires a scoped store. A missing ranker enables literal search.
func New(store Store, ranker Ranker) *Service { return &Service{store: store, ranker: ranker} }

type Hit struct {
	Item
	MatchedBy string `json:"matched_by"`
}

type Results struct {
	Hits               []Hit `json:"hits"`
	RankingUnavailable bool  `json:"ranking_unavailable,omitempty"`
}

func (s *Service) Search(ctx context.Context, input Query) (Results, error) {
	result := Results{Hits: []Hit{}}
	input.Query = strings.TrimSpace(input.Query)
	if input.Query == "" || utf8.RuneCountInString(input.Query) > 256 || len(input.ProjectID) > 128 || strings.ContainsRune(input.ProjectID, 0) {
		return result, ErrQuery
	}
	switch input.Source {
	case "", "all", "chat", "memory", "canvas", "audio":
	default:
		return result, ErrQuery
	}
	store := s.store
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	var terms []string
	result.RankingUnavailable = s.ranker == nil
	if s.ranker != nil {
		var err error
		terms, err = s.ranker.Terms(ctx, input.Query)
		if ctx.Err() != nil {
			return result, ctx.Err()
		}
		if err != nil {
			result.RankingUnavailable = true
			terms = nil
		}
	}
	candidates, err := store.StudioCandidates(ctx, input, terms)
	if err != nil || len(candidates) == 0 {
		return result, err
	}
	var matches []searchworker.Match
	if !result.RankingUnavailable {
		texts := make([]string, len(candidates))
		for i, c := range candidates {
			texts[i] = studioPassage(c)
		}
		matches, err = s.ranker.Lexical(ctx, input.Query, texts)
		if ctx.Err() != nil {
			return result, ctx.Err()
		}
		if err != nil {
			result.RankingUnavailable = true
			matches = nil
		}
	}
	current, err := store.CurrentStudioCandidates(ctx, input, candidates)
	if err != nil {
		return result, err
	}
	if ctx.Err() != nil {
		return result, ctx.Err()
	}
	result.Hits = studioHits(candidates, current, matches)
	return result, nil
}

func studioPassage(c Candidate) string {
	if c.RankingTitle == "" {
		// Titles compete separately. Repeating them on each turn would
		// attribute title matches to unrelated messages.
		return c.Excerpt
	}
	if c.Excerpt == "" {
		return c.RankingTitle
	}
	// Library and audio titles fit alongside their matched window.
	return c.RankingTitle + "\n" + c.Excerpt
}

// An exact ID wins over a longer ID containing it. Rank full phrases before
// individual keywords and keep literal substrings that are not whole tokens.
// A title and a turn can qualify independently, but open each chat only once.
func studioHits(candidates []Candidate, current []bool, matches []searchworker.Match) []Hit {
	hits := []Hit{}
	type location struct {
		kind, id string
		segment  int
	}
	seen := map[location]int{}
	counts := map[string]int{}
	add := func(i int, reason string) {
		c := candidates[i]
		key := location{kind: c.Kind, id: c.ID}
		if c.StudioTiming != nil {
			key.segment = c.SegmentIndex
		}
		if !current[i] {
			return
		}
		if previous, ok := seen[key]; ok {
			// Keep the winning rank, but navigate to a matching turn
			// when both it and the title qualified in the same tier.
			if hits[previous].MatchedBy == reason && hits[previous].MessageID == "" && c.MessageID != "" {
				hits[previous].Item = c.Item
			}
			return
		}
		if counts[c.Kind] >= 50 {
			return
		}
		seen[key] = len(hits)
		counts[c.Kind]++
		hits = append(hits, Hit{Item: c.Item, MatchedBy: reason})
	}
	for _, m := range matches {
		if m.Exact {
			add(m.Index, "exact")
		}
	}
	for _, m := range matches {
		if candidates[m.Index].Literal {
			add(m.Index, "literal")
		}
	}
	for i, c := range candidates {
		if c.Literal {
			add(i, "literal")
		}
	}
	for _, m := range matches {
		add(m.Index, "keyword")
	}
	return hits
}
