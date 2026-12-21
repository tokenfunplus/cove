// Package intent ranks local suggestions. It neither opens apps nor reads storage.
package intent

import (
	"maps"
	"math"
	"slices"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"
)

type Kind string

const (
	Skill  Kind = "skill"
	App    Kind = "app"
	Memory Kind = "memory"
)

type Candidate struct {
	Kind                  Kind
	ID, Name, Description string
	Examples              []string
	// Only App candidates supply manifest examples and declared action IDs.
	SuggestFor, Actions []string
}

type Example struct {
	Text  string
	Kinds []Kind
}

type Match struct {
	Kind  Kind
	ID    string
	Score float64
}

var kinds = [...]Kind{Skill, App, Memory}

type weights [len(kinds)]float64

// Model is immutable after training. Each label has an independent logistic
// classifier so a single prompt can request a tool, an app and a saved fact.
type Model struct {
	params      map[string]weights
	corrections map[string]weights
}

func normalize(text string) string {
	var out strings.Builder
	out.Grow(len(text))
	var previous rune
	for _, c := range text {
		if !unicode.IsLetter(c) && !unicode.IsDigit(c) {
			previous = 0
			continue
		}
		// Treat transitions between Han and Latin scripts as boundaries so
		// an acronym such as OCR can be recognized without surrounding spaces.
		if out.Len() != 0 && (previous == 0 || unicode.Is(unicode.Han, c) != unicode.Is(unicode.Han, previous)) {
			out.WriteByte(' ')
		}
		out.WriteRune(unicode.ToLower(c))
		previous = c
	}
	return out.String()
}

// Use words for space-delimited scripts and overlapping bigrams for Han
// text. Slice the normalized string so scanning even a long catalog entry
// does not require materializing a copy of every bigram.
func scanTerms(text string, visit func(string)) {
	for word := range strings.FieldsSeq(text) {
		first, _ := utf8.DecodeRuneInString(word)
		if !unicode.Is(unicode.Han, first) {
			visit(word)
			continue
		}
		start := 0
		for i, c := range word {
			if i > 0 {
				visit(word[start : i+utf8.RuneLen(c)])
				start = i
			}
		}
	}
}

// Keep first occurrence order so floating point updates are repeatable.
func terms(text string) []string {
	var result []string
	seen := make(map[string]bool)
	scanTerms(text, func(word string) {
		if !seen[word] {
			seen[word] = true
			result = append(result, word)
		}
	})
	return result
}

func sigmoid(x float64) float64 { return 1 / (1 + math.Exp(-x)) }

func (m *Model) predict(features []string) weights {
	var logits weights
	for _, f := range features {
		for i, w := range m.params[f] {
			logits[i] += w
		}
	}
	scale := math.Sqrt(float64(len(features)))
	for i, sum := range logits {
		logits[i] = sigmoid(sum / scale)
	}
	return logits
}

var base = sync.OnceValue(func() *Model { return fit(trainingExamples()) })

// Train shares the immutable bundled model. Only explicitly labeled
// corrections update a private copy. Their order is oldest first.
func Train(extra []Example) *Model {
	trained := base()
	if len(extra) == 0 {
		return trained
	}
	m := &Model{params: maps.Clone(trained.params), corrections: make(map[string]weights)}
	latest := make(map[string]int)
	for i, e := range extra {
		latest[normalize(e.Text)] = i
	}
	var active []Example
	for i, e := range extra {
		if latest[normalize(e.Text)] == i {
			active = append(active, e)
		}
	}
	m.learn(active, true)
	return m
}

func fit(examples []Example) *Model {
	m := &Model{params: make(map[string]weights)}
	m.learn(examples, false)
	return m
}

func (m *Model) learn(examples []Example, personal bool) {
	// Resolve terms once. A dense workspace avoids repeated string lookups
	// inside the gradient loop while preserving a sparse model at rest.
	type sample struct {
		features    []int
		labels      weights
		step, scale float64
	}
	ids := map[string]int{"": 0}
	params := []weights{m.params[""]}
	samples := make([]sample, 0, len(examples))
	for _, e := range examples {
		key := normalize(e.Text)
		if key == "" {
			continue
		}
		var row sample
		for _, f := range terms(key) {
			id, ok := ids[f]
			if !ok {
				id = len(params)
				ids[f] = id
				params = append(params, m.params[f])
			}
			row.features = append(row.features, id)
		}
		row.features = append(row.features, 0)
		row.scale = math.Sqrt(float64(len(row.features)))
		row.step = 0.35 / row.scale
		for j, k := range kinds {
			if slices.Contains(e.Kinds, k) {
				row.labels[j] = 1
			}
		}
		if personal {
			row.step *= 3
			m.corrections[key] = row.labels
		}
		samples = append(samples, row)
	}
	// L2-normalized binary inputs give short and long examples comparable
	// update sizes. Freeze the global bias when adapting to corrections.
	for range 24 {
		for _, row := range samples {
			var sum weights
			for _, id := range row.features {
				for i, w := range params[id] {
					sum[i] += w
				}
			}
			var delta weights
			for i, y := range row.labels {
				delta[i] = row.step * (y - sigmoid(sum[i]/row.scale))
			}
			for _, id := range row.features {
				if personal && id == 0 {
					continue
				}
				for i := range kinds {
					params[id][i] += delta[i]
				}
			}
		}
	}
	for f, id := range ids {
		m.params[f] = params[id]
	}
}
