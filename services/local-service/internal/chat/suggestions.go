package chat

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	intent "github.com/tokenfunplus/cove-intent"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type SuggestionApps interface {
	SuggestionApps(context.Context) []intent.Candidate
}

type SuggestionScope struct {
	ConversationID string `json:"conversation_id"`
	ProjectID      string `json:"project_id"`
}

type Suggestion struct {
	Kind        intent.Kind `json:"kind"`
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	Description string      `json:"description"`
}

type LocalSuggestions struct {
	Matches           []Suggestion         `json:"matches"`
	Memories          []persistence.Memory `json:"memories"`
	CorrectionCount   int                  `json:"correction_count"`
	SemanticAvailable bool                 `json:"semantic_available"`
	SemanticUsed      bool                 `json:"semantic_used"`
}

var localSkills = []intent.Candidate{
	{Kind: intent.Skill, ID: "ocr", Name: "Extract text", Description: "Read text from an image or PDF on this Mac.", Examples: []string{"scan receipt", "OCR screenshot"}},
	{Kind: intent.Skill, ID: "transcribe", Name: "Transcribe audio", Description: "Convert a recording or a voice memo to text."},
	{Kind: intent.Skill, ID: "remove-background", Name: "Remove background", Description: "Cut out the subject of a photo and save a transparent PNG."},
	{Kind: intent.Skill, ID: "search-documents", Name: "Search local documents", Description: "Choose library documents and find relevant passages."},
	{Kind: intent.Skill, ID: "generate-image", Name: "Generate an image", Description: "Choose a local image model to draw a picture from a prompt."},
}

type suggestionState struct {
	apps SuggestionApps
	// Both the base and the adapted model are immutable. Replace them under startMu.
	base      *intent.Model
	model     *intent.Model
	projectID string
	count     int
	vectors   suggestionVectors
}

func (s *Service) SetSuggestionApps(apps SuggestionApps) { s.suggestions.apps = apps }

// SetIntentModel invalidates the scoped classifier and any in-flight ranking.
// The next query reapplies the current project's private corrections.
func (s *Service) SetIntentModel(model *intent.Model) {
	s.startMu.Lock()
	defer s.startMu.Unlock()
	s.suggestions.base = model
	s.suggestions.reset()
}

func (state *suggestionState) reset() {
	state.model = nil
	state.vectors.clear()
}

// Check the current membership while holding startMu, the same lock used for
// moves and deletion. A stale composer cannot train or save into another project.
func (s *Service) memoryStore(ctx context.Context, scope SuggestionScope) (persistence.MemoryStore, error) {
	store, ok := s.store.(persistence.MemoryStore)
	if !ok {
		return nil, errors.New("local suggestions are unavailable")
	}
	project, err := store.MemoryProject(ctx, scope.ConversationID)
	if err != nil {
		return nil, err
	}
	if project != scope.ProjectID {
		return nil, persistence.ErrMemoryChanged
	}
	return store, nil
}

func (s *Service) SaveMemory(ctx context.Context, scope SuggestionScope, in persistence.Memory) (persistence.Memory, error) {
	s.startMu.Lock()
	defer s.startMu.Unlock()
	store, err := s.memoryStore(ctx, scope)
	if err != nil {
		return persistence.Memory{}, err
	}
	entry, err := store.SaveMemory(ctx, scope.ConversationID, in)
	if err == nil {
		s.invalidateMemory(entry.ID)
	}
	return entry, err
}

func (s *Service) DeleteMemory(ctx context.Context, scope SuggestionScope, id string, revision int64) error {
	s.startMu.Lock()
	defer s.startMu.Unlock()
	store, err := s.memoryStore(ctx, scope)
	if err != nil {
		return err
	}
	if err := store.DeleteMemory(ctx, scope.ConversationID, id, revision); err != nil {
		return err
	}
	s.invalidateMemory(id)
	return nil
}

func (s *Service) invalidateMemory(id string) {
	s.suggestions.vectors.clear()
	s.webMu.Lock()
	defer s.webMu.Unlock()
	for token, item := range s.webSources {
		if ref := item.document.Memory; ref != nil && ref.ID == id {
			delete(s.webSources, token)
		}
	}
}

func (s *Service) PrepareMemory(ctx context.Context, scope SuggestionScope, owner, id string, revision int64) (PreparedWebSource, error) {
	if owner == "" {
		return PreparedWebSource{}, persistence.ErrInvalidMemory
	}
	s.startMu.Lock()
	defer s.startMu.Unlock()
	store, err := s.memoryStore(ctx, scope)
	if err != nil {
		return PreparedWebSource{}, err
	}
	entries, err := store.ListMemories(ctx, scope.ConversationID)
	if err != nil {
		return PreparedWebSource{}, err
	}
	for _, entry := range entries {
		if entry.ID != id || entry.Revision != revision {
			continue
		}
		source, err := documents.Parse(ctx, documents.Input{Name: "Saved memory.txt", Data: []byte(entry.Text)})
		if err != nil {
			return PreparedWebSource{}, err
		}
		source.Memory = &documents.MemoryReference{ID: id, Scope: entry.Scope, Revision: revision}
		s.webMu.Lock()
		epoch := s.webEpoch
		s.webMu.Unlock()
		return s.registerDraftSource(ctx, owner, source, epoch)
	}
	return PreparedWebSource{}, persistence.ErrMemoryChanged
}

// Recheck scope and revision before accepting each new Batch. Retries and
// branches have their own immutable source snapshots and never reach here.
func (s *Service) checkMemorySources(ctx context.Context, conversationID string, sources []documents.Prepared) error {
	var allowed map[string]int64
	for _, source := range sources {
		if source.Memory == nil {
			continue
		}
		if allowed == nil {
			store, ok := s.store.(persistence.MemoryStore)
			if !ok {
				return documents.ErrInvalidDocument
			}
			entries, err := store.ListMemories(ctx, conversationID)
			if err != nil {
				return err
			}
			allowed = make(map[string]int64, len(entries))
			for _, entry := range entries {
				allowed[entry.ID] = entry.Revision
			}
		}
		if revision, ok := allowed[source.Memory.ID]; !ok || revision != source.Memory.Revision {
			return fmt.Errorf("%w: The saved memory changed or is unavailable in this chat. Remove it and review your selection.", documents.ErrInvalidDocument)
		}
	}
	return nil
}

func (s *Service) CorrectIntent(ctx context.Context, scope SuggestionScope, example persistence.IntentCorrection) error {
	s.startMu.Lock()
	defer s.startMu.Unlock()
	store, err := s.memoryStore(ctx, scope)
	if err != nil {
		return err
	}
	if err := store.SaveIntentCorrection(ctx, scope.ConversationID, example); err != nil {
		return err
	}
	s.suggestions.reset()
	return nil
}

func (s *Service) ClearIntentCorrections(ctx context.Context, scope SuggestionScope) error {
	s.startMu.Lock()
	defer s.startMu.Unlock()
	store, err := s.memoryStore(ctx, scope)
	if err != nil {
		return err
	}
	if err := store.ClearIntentCorrections(ctx, scope.ConversationID); err != nil {
		return err
	}
	s.suggestions.reset()
	return nil
}

// Corrections are shared within a project (or all ungrouped chats). Keep
// only the last scope's classifier. All writes and clears invalidate it.
func (s *Service) suggestionInputs(ctx context.Context, scope SuggestionScope, out *LocalSuggestions, rank bool, revision uint64) (*intent.Model, error) {
	s.startMu.Lock()
	defer s.startMu.Unlock()
	store, err := s.memoryStore(ctx, scope)
	if err != nil {
		return nil, err
	}
	out.Memories, err = store.ListMemories(ctx, scope.ConversationID)
	if err != nil {
		return nil, err
	}
	if out.Memories == nil {
		out.Memories = []persistence.Memory{}
	}
	if !rank {
		return nil, nil
	}
	state := &s.suggestions
	if state.model != nil && state.projectID == scope.ProjectID {
		out.CorrectionCount = state.count
		return state.model, nil
	}
	corrections, err := store.ListIntentCorrections(ctx, scope.ConversationID)
	if err != nil {
		return nil, err
	}
	out.CorrectionCount = len(corrections)
	base := state.base
	if base == nil {
		return nil, nil
	}
	// Apply corrections without blocking Send. Ignore work from an old model or scope.
	s.startMu.Unlock()
	model := trainSuggestions(base, corrections)
	s.startMu.Lock()
	if revision != state.vectors.revision() {
		return nil, persistence.ErrMemoryChanged
	}
	state.model, state.projectID, state.count = model, scope.ProjectID, len(corrections)
	return model, nil
}

func trainSuggestions(base *intent.Model, corrections []persistence.IntentCorrection) *intent.Model {
	extra := make([]intent.Example, 0, len(corrections))
	for _, correction := range corrections {
		example := intent.Example{Text: correction.Text}
		for _, kind := range correction.Kinds {
			example.Kinds = append(example.Kinds, intent.Kind(kind))
		}
		extra = append(extra, example)
	}
	return base.WithCorrections(extra)
}

func (s *Service) suggestionCatalog(ctx context.Context, memories []persistence.Memory) []intent.Candidate {
	catalog := append([]intent.Candidate(nil), localSkills...)
	if s.suggestions.apps != nil {
		catalog = append(catalog, s.suggestions.apps.SuggestionApps(ctx)...)
	}
	for _, memory := range memories {
		catalog = append(catalog, intent.Candidate{Kind: intent.Memory, ID: memory.ID, Name: "Saved memory", Description: memory.Text})
	}
	return catalog
}

func (s *Service) InspectSuggestions(ctx context.Context, scope SuggestionScope, query string, semantic bool) (LocalSuggestions, error) {
	out := LocalSuggestions{Matches: []Suggestion{}}
	if utf8.RuneCountInString(query) > 512 {
		return out, persistence.ErrInvalidMemory
	}
	// Never hold the admission lock over App discovery or local inference.
	// A concurrent deletion or move must invalidate the whole response,
	// including the ordinary matches used when embedding is unavailable.
	revision := s.suggestions.vectors.revision()
	model, err := s.suggestionInputs(ctx, scope, &out, true, revision)
	if err != nil {
		return LocalSuggestions{}, err
	}
	// Manual memory management stays available without an intent model.
	if model == nil {
		return out, nil
	}
	query = strings.TrimSpace(query)
	embedding := s.suggestionEmbedding()
	out.SemanticAvailable = embedding != ""
	if query == "" {
		return out, nil
	}
	catalog := s.suggestionCatalog(ctx, out.Memories)
	var scores map[string]float64
	if semantic && embedding != "" {
		scores = s.semanticScores(ctx, embedding, query, catalog, revision)
		out.SemanticUsed = scores != nil
	}
	if err := ctx.Err(); err != nil {
		return LocalSuggestions{}, err
	}
	for _, match := range model.Rank(query, catalog, scores) {
		for _, candidate := range catalog {
			if candidate.Kind == match.Kind && candidate.ID == match.ID {
				out.Matches = append(out.Matches, Suggestion{Kind: candidate.Kind, ID: candidate.ID, Name: candidate.Name, Description: candidate.Description})
				break
			}
		}
	}
	if revision != s.suggestions.vectors.revision() {
		return LocalSuggestions{}, persistence.ErrMemoryChanged
	}
	return out, nil
}
