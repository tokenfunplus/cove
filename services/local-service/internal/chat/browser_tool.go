package chat

import (
	"context"
	"errors"
	"strings"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

// BrowserTool runs a single isolated local request. It shares Chat's model
// admission and shutdown slot with App tasks, without opening a conversation.
func (s *Service) BrowserTool(ctx context.Context, model, body string) (string, error) {
	return s.localExchange(ctx, model, []provider.ProviderMessage{{Role: "user", Content: body}}, localExchangeOptions{workspacePrompt: true})
}

// TemporaryChat receives only the transcript in the current dialog. Exclude the workspace prompt.
func (s *Service) TemporaryChat(ctx context.Context, model string, turns []string) (string, error) {
	if len(turns) == 0 || len(turns) > 63 || len(turns)%2 == 0 {
		return "", ErrInvalidTemporaryChat
	}
	size := 0
	messages := make([]provider.ProviderMessage, 0, len(turns))
	for i, body := range turns {
		size += len(body)
		if size > 128<<10 || strings.TrimSpace(body) == "" {
			return "", ErrInvalidTemporaryChat
		}
		role := "user"
		if i%2 != 0 {
			role = "assistant"
		}
		messages = append(messages, provider.ProviderMessage{Role: role, Content: body})
	}
	return s.localExchange(ctx, model, messages, localExchangeOptions{})
}

var ErrInvalidTemporaryChat = errors.New("invalid temporary conversation")

type localExchangeOptions struct {
	workspacePrompt bool
	temperature     *float64
}

func (s *Service) localExchange(ctx context.Context, model string, turns []provider.ProviderMessage, options localExchangeOptions) (string, error) {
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
	if options.temperature != nil {
		params.Temperature = options.temperature
	}
	if options.workspacePrompt && strings.TrimSpace(prompt) != "" {
		messages = append(messages, provider.ProviderMessage{Role: "system", Content: prompt})
	}
	messages = append(messages, turns...)
	return s.readAppCompletion(run, provider.CompletionInput{
		Profile: c.profile, Secret: c.secret, Messages: messages,
		GenerationParameters: providerGenerationParameters(effectiveGenerationParameters(params, c.profile.Kind)),
	})
}
