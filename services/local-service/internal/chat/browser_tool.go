package chat

import (
	"context"
	"strings"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

// BrowserTool runs a single isolated local request. It shares Chat's model
// admission and shutdown slot with App tasks, without opening a conversation.
func (s *Service) BrowserTool(ctx context.Context, model, body string) (string, error) {
	if !localmodels.IsChatModel(model) || s.profiles == nil || s.provider == nil {
		return "", ErrLocalOnly
	}
	targets, prompt, params, err := s.activeModelSet(ctx, SendInput{
		LocalOnly: true, LocalModelID: model, ProviderID: localmodels.ProviderID, ModelID: model,
	})
	if err != nil {
		return "", err
	}
	connections, err := s.resolveTargets(ctx, targets)
	if err != nil {
		return "", err
	}
	c := connections[0]
	if c.profile.Kind != provider.KindLocal || c.profile.ID != localmodels.ProviderID {
		return "", ErrLocalOnly
	}
	s.startMu.Lock()
	if err = s.requireGenerationIdle(ctx); err == nil {
		err = s.checkResolvedProfile(ctx, c.profile)
	}
	if err != nil {
		s.startMu.Unlock()
		return "", err
	}
	run, cancel := context.WithTimeout(ctx, s.timeout)
	done := make(chan struct{})
	w := &s.appTask
	w.Lock()
	w.cancel, w.done = cancel, done
	w.Unlock()
	s.startMu.Unlock()
	defer func() {
		cancel()
		w.Lock()
		w.cancel, w.done = nil, nil
		close(done)
		w.Unlock()
	}()
	messages := []provider.ProviderMessage{}
	if strings.TrimSpace(prompt) != "" {
		messages = append(messages, provider.ProviderMessage{Role: "system", Content: prompt})
	}
	messages = append(messages, provider.ProviderMessage{Role: "user", Content: body})
	return s.readAppCompletion(run, provider.CompletionInput{
		Profile: c.profile, Secret: c.secret, Messages: messages,
		GenerationParameters: providerGenerationParameters(effectiveGenerationParameters(params, c.profile.Kind)),
	})
}
