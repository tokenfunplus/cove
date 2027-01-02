package chat

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

type ProjectPreview struct {
	SelectedGenerationIDs []string
	Messages              []provider.ProviderMessage
	Project               *persistence.ProjectContext
	Expected              persistence.ProjectExpectation
}

func (s *Service) PreviewProjectGenerationContext(ctx context.Context, input SendInput) (ProjectPreview, error) {
	p, x, e := s.PreviewProjectContext(ctx, input.ConversationID)
	if e != nil {
		return ProjectPreview{}, e
	}
	input.PreviewOnly = true
	input.previewProject = p
	input.previewProjectSet = true
	preview, e := s.buildGenerationPreview(ctx, input)
	preview.Project, preview.Expected = p, x
	return preview, e
}

type ProjectChat interface {
	ListProjectConversations(context.Context, bool, string) ([]persistence.Conversation, error)
	PreviewProjectGenerationContext(context.Context, SendInput) (ProjectPreview, error)
	ListProjects(context.Context) ([]persistence.Project, error)
	GetProject(context.Context, string) (persistence.Project, error)
	SetProjectLocal(context.Context, string, bool) error
	SaveProject(context.Context, string, persistence.ProjectInput) (persistence.Project, error)
	AddProjectSource(context.Context, string, int64, documents.Input, string, string, ...bool) (persistence.Project, error)
	RemoveProjectSource(context.Context, string, string, int64) (persistence.Project, error)
	CreateProjectConversation(context.Context, string, string, string) (persistence.Conversation, error)
	MoveProjectConversation(context.Context, string, string, int64, ...bool) error
	DeleteProject(context.Context, string, int64, bool, string, string, ...bool) error
	PreviewProjectContext(context.Context, string) (*persistence.ProjectContext, persistence.ProjectExpectation, error)
}

func (s *Service) projectStore() (persistence.ProjectStore, error) {
	p, ok := s.store.(persistence.ProjectStore)
	if !ok {
		return nil, errors.New("project storage is unavailable")
	}
	return p, nil
}
func (s *Service) ListProjectConversations(ctx context.Context, archived bool, id string) ([]persistence.Conversation, error) {
	p, e := s.projectStore()
	if e != nil {
		return nil, e
	}
	return p.ListProjectConversations(ctx, archived, id)
}
func (s *Service) ListProjects(ctx context.Context) ([]persistence.Project, error) {
	p, e := s.projectStore()
	if e != nil {
		return nil, e
	}
	projects, e := p.ListProjects(ctx)
	for i := range projects {
		projects[i].LocalOnly = s.privacy.Local(projects[i].ID)
	}
	return projects, e
}
func (s *Service) projectWithPolicy(p persistence.Project, err error) (persistence.Project, error) {
	p.LocalOnly = s.privacy.Local(p.ID)
	return p, err
}

func (s *Service) GetProject(ctx context.Context, id string) (persistence.Project, error) {
	p, e := s.projectStore()
	if e != nil {
		return persistence.Project{}, e
	}
	return s.projectWithPolicy(p.GetProject(ctx, id))
}
func (s *Service) SaveProject(ctx context.Context, id string, in persistence.ProjectInput) (persistence.Project, error) {
	p, e := s.projectStore()
	if e != nil {
		return persistence.Project{}, e
	}
	return s.projectWithPolicy(p.SaveProject(ctx, id, in))
}
func (s *Service) AddProjectSource(ctx context.Context, id string, rev int64, input documents.Input, owner, token string, reviewedLocalOnly ...bool) (persistence.Project, error) {
	p, e := s.projectStore()
	if e != nil {
		return persistence.Project{}, e
	}
	var source documents.Prepared
	if token != "" {
		if len(input.Data) > 0 {
			return persistence.Project{}, persistence.ErrInvalidProject
		}
		items, err := s.preparedWebSources(owner, []string{token})
		if err != nil {
			return persistence.Project{}, err
		}
		source = items[0]
		if source.Memory != nil {
			return persistence.Project{}, persistence.ErrInvalidProject
		}
	} else {
		source, e = s.parseAttachment(ctx, input)
		if e != nil {
			return persistence.Project{}, e
		}
	}
	// Privacy policy changes do not bump the project revision. Serialize
	// reviewed additions with SetProjectLocal through the source write.
	if len(reviewedLocalOnly) > 0 {
		s.startMu.Lock()
		defer s.startMu.Unlock()
		if len(reviewedLocalOnly) != 1 || reviewedLocalOnly[0] != s.privacy.Local(id) {
			return persistence.Project{}, persistence.ErrProjectChanged
		}
	}
	result, e := p.AddProjectSource(ctx, id, rev, source)
	if e == nil && token != "" {
		s.ReleaseWebSource(ctx, owner, token)
	}
	return s.projectWithPolicy(result, e)
}
func (s *Service) RemoveProjectSource(ctx context.Context, id, source string, rev int64) (persistence.Project, error) {
	p, e := s.projectStore()
	if e != nil {
		return persistence.Project{}, e
	}
	var result persistence.Project
	change := func() error {
		snapshot, err := s.projectSourceSnapshot(ctx, id, source)
		if err != nil {
			return err
		}
		result, err = p.RemoveProjectSource(ctx, id, source, rev)
		if result.ID != "" {
			s.invalidateProjectSource(id, snapshot)
		}
		return err
	}
	if s.retrieval != nil {
		e = s.retrieval.Exclusive(ctx, change)
	} else {
		e = change()
	}
	return s.projectWithPolicy(result, e)
}
func (s *Service) CreateProjectConversation(ctx context.Context, title, project, source string) (persistence.Conversation, error) {
	p, e := s.projectStore()
	if e != nil {
		return persistence.Conversation{}, e
	}
	return p.CreateProjectConversation(ctx, title, project, source)
}
func (s *Service) PreviewProjectContext(ctx context.Context, id string) (*persistence.ProjectContext, persistence.ProjectExpectation, error) {
	p, ok := s.store.(persistence.ProjectStore)
	if !ok {
		return nil, persistence.ProjectExpectation{}, nil
	}
	return p.PreviewProjectContext(ctx, id)
}
func (s *Service) MoveProjectConversation(ctx context.Context, id, project string, rev int64, confirmLocalExit ...bool) error {
	s.startMu.Lock()
	defer s.startMu.Unlock()
	if s.phone != nil && s.phone.id == id {
		return ErrGenerationInProgress
	}
	if e := s.requireConversationIdle(ctx, id); e != nil {
		return e
	}
	p, e := s.projectStore()
	if e != nil {
		return e
	}
	if !s.privacy.Local(project) && !confirmedLocalExit(confirmLocalExit) {
		private, err := s.projectRequiresLocal(ctx, id, nil)
		if err != nil {
			return err
		}
		if private {
			return ErrProjectLocalExit
		}
	}
	if e := p.MoveConversation(ctx, id, project, rev); e != nil {
		return e
	}
	s.suggestions.vectors.clear()
	return nil
}
func (s *Service) DeleteProject(ctx context.Context, id string, rev int64, removeConversations bool, membershipToken, libraryToken string, confirmLocalExit ...bool) error {
	s.startMu.Lock()
	defer s.startMu.Unlock()
	p, e := s.projectStore()
	if e != nil {
		return e
	}
	current, e := p.GetProject(ctx, id)
	if e != nil {
		return e
	}
	if current.Revision != rev || current.LibraryToken != libraryToken || (removeConversations && current.MembershipToken != membershipToken) {
		return persistence.ErrProjectChanged
	}
	if !removeConversations && s.privacy.Local(id) && !confirmedLocalExit(confirmLocalExit) {
		return ErrProjectLocalExit
	}
	var pending error
	for _, archived := range []bool{false, true} {
		items, err := p.ListProjectConversations(ctx, archived, id)
		if err != nil {
			return err
		}
		for _, c := range items {
			if removeConversations {
				err = s.stopConversationWork(ctx, c.ID)
				if errors.Is(err, ErrGenerationSavePending) {
					pending = err
					continue
				}
			} else {
				err = s.requireConversationIdle(ctx, c.ID)
			}
			if err != nil {
				return err
			}
		}
	}
	if pending != nil {
		return pending
	}
	if e := p.DeleteProject(ctx, id, rev, removeConversations, membershipToken, libraryToken); e != nil {
		return e
	}
	s.suggestions.reset()
	return nil
}
func projectInstructions(base string, p *persistence.ProjectContext) string {
	if p == nil || p.Instructions == "" {
		return base
	}
	if base == "" {
		return p.Instructions
	}
	return base + "\n\nProject instructions:\n" + p.Instructions
}
func projectUserContent(body string, p *persistence.ProjectContext) string {
	if p == nil {
		return body
	}
	return p.ReferencePrefix + body
}
func validateMessages(messages []provider.ProviderMessage) error {
	n := 0
	for _, m := range messages {
		n += utf8.RuneCountInString(m.Content)
	}
	if n > documents.MaxContextCharacters {
		return documents.ErrContextLimit
	}
	return nil
}
func (s *Service) projectForInput(ctx context.Context, input SendInput, attachments []documents.Prepared, content, base string) (*persistence.ProjectContext, error) {
	p := input.previewProject
	var e error
	if !input.previewProjectSet {
		p, _, e = s.PreviewProjectContext(ctx, input.ConversationID)
	}
	if e != nil {
		return nil, e
	}
	count, chars := len(attachments), 0
	for _, a := range attachments {
		chars += a.Characters
	}
	if p != nil {
		for _, a := range p.Sources {
			for _, attachment := range attachments {
				if input.EditOfBatchID == "" && attachment.Retrieval != nil && a.Snapshot.ID == attachment.ID {
					return nil, fmt.Errorf("%w: This source is already included by the project. Change its use to Search when needed before attaching selected passages.", documents.ErrInvalidDocument)
				}
			}
			count++
			chars += a.Snapshot.Characters
		}
	}
	if count > documents.MaxFiles || chars > documents.MaxSourceCharacters {
		return nil, fmt.Errorf("%w: Fixed project sources and turn attachments must fit within four sources and 120,000 extracted characters.", documents.ErrInvalidDocument)
	}
	var items []persistence.ContextItem
	if input.EditOfBatchID != "" {
		items, e = s.store.LoadGenerationBatchContext(ctx, input.EditOfBatchID)
	} else {
		items, e = s.store.LoadBatchContext(ctx, input.ConversationID)
	}
	if e != nil {
		return nil, e
	}
	batch := persistence.GenerationBatch{ProjectContext: p}
	messages := messagesFromBatchContext(batch, content, persistence.GenerationConfigurationSnapshot{SystemPrompt: base}, items)
	if input.PreviewOnly {
		return p, nil
	}
	if err := validateMessages(messages); err != nil {
		return nil, err
	}
	return p, s.privacy.check(ctx, input.ClientRequestID, p, input.reviewModels, messages, input.reviewWeb)
}
func readProjectAttachment(ctx context.Context, store persistence.ChatStore, batch, document string) (documents.Input, error) {
	p, ok := store.(interface {
		ReadBatchProjectOriginal(context.Context, string, string) (documents.Input, error)
	})
	if !ok {
		return documents.Input{}, sql.ErrNoRows
	}
	return p.ReadBatchProjectOriginal(ctx, batch, document)
}
