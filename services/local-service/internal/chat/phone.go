package chat

import (
	"context"
	"strings"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

// PhoneThread is an in-process capability. Only Chat constructs a SendInput
// with an active lease. A desktop request cannot set it through JSON.
type PhoneThread struct {
	service           *Service
	id, model, prefix string
	revoke            context.CancelFunc
}

func (s *Service) OpenPhoneThread(ctx context.Context, model string, revoke context.CancelFunc) (*PhoneThread, error) {
	if !localmodels.IsChatModel(model) {
		return nil, ErrLocalOnly
	}
	s.startMu.Lock()
	defer s.startMu.Unlock()
	if s.phone != nil {
		return nil, ErrGenerationInProgress
	}
	if err := s.requireGenerationIdle(ctx); err != nil {
		return nil, err
	}
	conversation, err := s.store.CreateConversation(ctx, "")
	if err != nil {
		return nil, err
	}
	s.phone = &PhoneThread{s, conversation.ID, model, "phone/" + uuid.NewString() + "/", revoke}
	return s.phone, nil
}
func (t *PhoneThread) ID() string { return t.id }
func (t *PhoneThread) Send(ctx context.Context, id, body string) (GenerationBatchStart, error) {
	return t.service.StartGenerationBatch(ctx, SendInput{
		phone: t, ConversationID: t.id, ClientRequestID: t.prefix + id, Body: body, LocalOnly: true,
		ContinueAfterUnanswered: true, LocalModelID: t.model,
		ExpectedTargets: []ExpectedGenerationTarget{{ProviderID: localmodels.ProviderID, ModelID: t.model}},
	})
}
func (t *PhoneThread) Owns(b persistence.GenerationBatch) bool {
	return b.ConversationID == t.id && b.LocalOnly && strings.HasPrefix(b.ClientRequestID, t.prefix)
}
func (t *PhoneThread) Close() {
	s := t.service
	s.startMu.Lock()
	defer s.startMu.Unlock()
	if s.phone == t {
		s.phone = nil
	}
}

// Called under startMu at the commit boundary, after resolving the model.
func (s *Service) checkPhoneLease(input SendInput) error {
	if input.phone != nil {
		if s.phone != input.phone || input.ConversationID != input.phone.id {
			return ErrLocalOnly
		}
	} else if s.phone != nil && input.ConversationID == s.phone.id {
		return ErrGenerationInProgress
	}
	return nil
}
