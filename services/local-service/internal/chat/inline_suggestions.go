package chat

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/intent"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type InlineMatch struct {
	Kind intent.Kind `json:"kind"`
	ID   string      `json:"id"`
	Name string      `json:"name"`
}

type InlineSuggestions struct {
	Suppressed  bool          `json:"suppressed,omitempty"`
	Matches     []InlineMatch `json:"matches"`
	MemoryCount int           `json:"memory_count"`
	Proposals   []string      `json:"proposals"`
}

// SuggestInline uses the complete short draft or skips it. A truncated draft
// could omit an instruction declining a suggestion. Never load a model worker
// or include saved memory contents in this background response.
func (s *Service) SuggestInline(ctx context.Context, scope SuggestionScope, query string, automatic, extraction bool) (InlineSuggestions, error) {
	out := InlineSuggestions{Matches: []InlineMatch{}, Proposals: []string{}}
	if (!automatic && !extraction) || strings.TrimSpace(query) == "" || utf8.RuneCountInString(query) > 512 {
		return out, nil
	}
	revision := s.suggestions.vectors.revision()
	var inputs LocalSuggestions
	model, err := s.suggestionInputs(ctx, scope, &inputs, automatic, revision)
	if err != nil {
		return InlineSuggestions{}, err
	}
	if automatic && model.SuppressesSuggestions(query) {
		out.Suppressed = true
		return out, ctx.Err()
	}
	if extraction {
		existing := make([]string, len(inputs.Memories))
		for i, entry := range inputs.Memories {
			existing[i] = entry.Text
		}
		out.Proposals = intent.MemoryCandidates(query, existing)
	}
	if automatic {
		catalog := s.suggestionCatalog(ctx, inputs.Memories)
		if err := ctx.Err(); err != nil {
			return InlineSuggestions{}, err
		}
		for _, match := range model.Suggest(query, catalog) {
			if match.Kind == intent.Memory {
				out.MemoryCount++
				continue
			}
			for _, item := range catalog {
				if item.Kind == match.Kind && item.ID == match.ID {
					out.Matches = append(out.Matches, InlineMatch{item.Kind, item.ID, item.Name})
					break
				}
			}
		}
	}
	if revision != s.suggestions.vectors.revision() {
		return InlineSuggestions{}, persistence.ErrMemoryChanged
	}
	return out, ctx.Err()
}
