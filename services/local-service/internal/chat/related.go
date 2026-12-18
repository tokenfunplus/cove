package chat

import (
	"context"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

type Related struct {
	Model string   `json:"model"`
	IDs   []string `json:"ids"`
}

func terms(s string) map[string]bool {
	words := map[string]bool{}
	var prev rune
	for _, r := range strings.ToLower(s) {
		if unicode.Is(unicode.Han, r) {
			if prev != 0 {
				words[string([]rune{prev, r})] = true
			}
			prev = r
		} else {
			prev = 0
		}
	}
	for _, word := range strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) }) {
		if utf8.RuneCountInString(word) >= 2 && !strings.Contains(" an and are as at be but by can do for in is it me my of on or so the to us we you your with from this that have about want like prefer would please ", " "+word+" ") {
			words[word] = true
		}
	}
	return words
}

func (s *Service) RelatedMemories(ctx context.Context, project, query string) (Related, error) {
	result := Related{IDs: []string{}}
	items, err := s.Library(ctx, project, "memory")
	if err != nil {
		return result, err
	}
	short := func(text string) string { r := []rune(text); return string(r[:min(len(r), 300)]) }
	texts := []string{short(query)}
	type match struct {
		id    string
		score float64
	}
	var matches []match
	q := terms(query)
	for _, v := range items {
		if v.Paused || v.ProjectID != "" && v.ProjectID != project {
			continue
		}
		text := v.Title + " " + v.Body
		var score float64
		for t := range terms(text) {
			if q[t] {
				score++
			}
		}
		matches = append(matches, match{v.ID, score})
		texts = append(texts, short(text))
		if len(matches) == 64 {
			break
		}
	}
	if len(matches) == 0 {
		return result, nil
	}
	models, _ := s.LocalModels()
	var model string
	for _, m := range models {
		if m.Role == "embedding" && m.State == "installed" && m.RuntimeReady {
			model = m.ID
			if model == localmodels.MultilingualEmbeddingID {
				break
			}
		}
	}
	if model != "" && s.retrieval != nil {
		if engine, e := s.retrieval.WithModel(model); e == nil {
			if scores, e := engine.Similarities(ctx, texts); e == nil {
				result.Model = model
				for i, score := range scores {
					matches[i].score = min(2, matches[i].score)*.12 + score - .38
				}
			}
		}
	}
	sort.SliceStable(matches, func(i, j int) bool { return matches[i].score > matches[j].score })
	for _, m := range matches {
		if m.score <= 0 || len(result.IDs) >= 3 {
			break
		}
		result.IDs = append(result.IDs, m.id)
	}
	return result, ctx.Err()
}
