package chat

import (
	"context"
	"strings"
	"unicode/utf8"

	intent "github.com/tokenfunplus/cove-intent"
	localintent "github.com/tokenfunplus/cove/services/local-service/internal/intent"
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
	// Older or stale clients cannot opt into inference by sending a draft.
	s.startMu.Lock()
	installed := s.suggestions.base != nil
	revision := s.suggestions.vectors.revision()
	s.startMu.Unlock()
	if !installed {
		return out, nil
	}
	var inputs LocalSuggestions
	model, err := s.suggestionInputs(ctx, scope, &inputs, automatic, revision)
	if err != nil {
		return InlineSuggestions{}, err
	}
	if automatic && model == nil {
		return out, nil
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
		out.Proposals = localintent.MemoryCandidates(query, existing)
	}
	if automatic {
		catalog := s.suggestionCatalog(ctx, inputs.Memories)
		if err := ctx.Err(); err != nil {
			return InlineSuggestions{}, err
		}
		matches := model.Suggest(query, catalog)
		// A single action may have many installed copies. Keep lookup linear.
		names := make(map[intent.Kind]map[string]string)
		for _, item := range catalog {
			if item.Kind == intent.Memory {
				continue
			}
			if names[item.Kind] == nil {
				names[item.Kind] = make(map[string]string)
			}
			names[item.Kind][item.ID] = item.Name
		}
		quiet := quietPanelRequest(strings.TrimSpace(query)) || rejectsAppUse.MatchString(query)
		for _, match := range matches {
			if match.Kind == intent.App && quiet {
				continue
			}
			if match.Kind == intent.Memory {
				out.MemoryCount++
			} else if name, ok := names[match.Kind][match.ID]; ok {
				out.Matches = append(out.Matches, InlineMatch{match.Kind, match.ID, name})
			}
		}
	}
	if revision != s.suggestions.vectors.revision() {
		return InlineSuggestions{}, persistence.ErrMemoryChanged
	}
	return out, ctx.Err()
}
