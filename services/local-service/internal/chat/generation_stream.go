package chat

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
	"github.com/tokenfunplus/cove/services/local-service/internal/websearch"
)

// Legacy attempts and Batch targets share one stream consumer and one
// settlement owner. Closing the stream first releases managed model leases
// even if the final write has to wait for storage to recover.
func (s *Service) runGeneration(ctx context.Context, g persistence.Generation, profile provider.Profile, secret credentials.Secret, messages []provider.ProviderMessage, toolCapable bool) {
	defer s.finishGeneration(g.ID)
	result := s.readGeneration(ctx, g, profile, secret, messages, toolCapable)
	result.GenerationID = g.ID
	s.settleGeneration(g, result)
}

func (s *Service) emitGeneration(g persistence.Generation, event GenerationEvent) {
	event.GenerationID = g.ID
	if g.GenerationBatchID == "" {
		s.publish(event)
		return
	}
	event.BatchID = g.GenerationBatchID
	event.TargetID = g.GenerationTargetID
	switch event.Type {
	case EventStopped, EventCompleted, EventFailed:
		s.publishBatchTerminal(event.BatchID, event)
	default:
		s.publishBatch(event)
	}
}

func failedGeneration(code, message string) persistence.GenerationSettlement {
	return persistence.GenerationSettlement{State: persistence.GenerationFailed, ErrorCode: code, ErrorMessage: message}
}

func stoppedGeneration(batchID string, err error) persistence.GenerationSettlement {
	// Preserve the single-generation timeout contract. Batches treat a
	// cancelled or expired stream as stopped.
	if batchID == "" && errors.Is(err, context.DeadlineExceeded) {
		return failedGeneration("timeout", "The Generation timed out.")
	}
	return persistence.GenerationSettlement{State: persistence.GenerationStopped, ErrorCode: "stopped", ErrorMessage: "Generation stopped."}
}

func (s *Service) readGeneration(ctx context.Context, g persistence.Generation, profile provider.Profile, secret credentials.Secret, messages []provider.ProviderMessage, toolCapable bool) persistence.GenerationSettlement {
	measurement := generationMeasurement{started: time.Now()}
	configuration := g.ConfigurationSnapshot
	if g.GenerationBatchID == "" {
		view, err := s.store.LoadConversation(ctx, g.ConversationID)
		if ctx.Err() != nil {
			return stoppedGeneration(g.GenerationBatchID, ctx.Err())
		}
		if err != nil {
			return failedGeneration("internal_error", "The conversation could not be loaded.")
		}
		if strings.TrimSpace(configuration.SystemPrompt) != "" {
			messages = append(messages, provider.ProviderMessage{Role: "system", Content: configuration.SystemPrompt})
		}
		for _, message := range view.Messages {
			messages = append(messages, provider.ProviderMessage{Role: message.Role, Content: message.Body})
		}
	}
	if ctx.Err() != nil {
		return stoppedGeneration(g.GenerationBatchID, ctx.Err())
	}
	completion := provider.CompletionInput{Profile: profile, Secret: secret, Messages: append([]provider.ProviderMessage(nil), messages...), GenerationParameters: providerGenerationParameters(configuration.GenerationParameters)}
	if configuration.WebSearch != nil {
		completion.Tools = websearch.Tools()
	}
	completion.Activity = func(activity string) { s.emitGeneration(g, GenerationEvent{Type: EventActivity, Activity: activity}) }
	var stream provider.CompletionStream
	var err error
	if configuration.MiniApp != nil {
		stream, err = s.openAppTurn(ctx, completion, *configuration.MiniApp, toolCapable)
	} else {
		stream, err = s.provider.Stream(ctx, completion)
	}
	if err != nil {
		if ctx.Err() != nil {
			return stoppedGeneration(g.GenerationBatchID, ctx.Err())
		}
		message := "Provider could not start the generation."
		if errors.Is(err, provider.ErrProtocol) && slices.ContainsFunc(messages, func(m provider.ProviderMessage) bool { return len(m.PNGImages) > 0 }) {
			message = "The Provider rejected the image request. Check that the selected model accepts PNG image input."
		}
		code := provider.StreamErrorCode(err)
		if configuration.WebSearch != nil {
			message = "The Provider could not start a Web search response. Check tool calling support or turn Web search off."
			if code == "provider_error" {
				code = "web_research_failed"
			}
		}
		return failedGeneration(code, message)
	}
	if configuration.WebSearch != nil {
		stream = &webCompletionStream{service: s, generation: g, input: completion, stream: stream}
	}
	defer stream.Close()
	var body, reasoning strings.Builder
	var finishReason string
	for {
		event, err := stream.Recv(ctx)
		if ctx.Err() != nil {
			return stoppedGeneration(g.GenerationBatchID, ctx.Err())
		}
		if err != nil {
			if configuration.WebSearch != nil {
				return failedGeneration("web_research_failed", "The Provider could not finish web research. Check tool calling support or turn Web search off.")
			}
			if errors.Is(err, ErrAppProposalInvalid) {
				return failedGeneration("app_proposal_invalid", "The model proposed an app action that could not be used. Choose an available action or continue with a normal reply.")
			}
			return failedGeneration("protocol_error", "The Provider stream ended without completion.")
		}
		measurement.observe(event)
		switch event.Type {
		case provider.EventWebActivity:
			if event.Reset {
				body.Reset()
				reasoning.Reset()
				finishReason = ""
			}
			s.emitGeneration(g, GenerationEvent{Type: EventWebActivity, WebActivity: event.WebActivity, Reset: event.Reset})
		case provider.EventStarted:
			_ = s.store.MarkGenerationStreaming(ctx, g.ID)
			s.emitGeneration(g, GenerationEvent{Type: EventStarted, Snapshot: &g.Snapshot})
		case provider.EventDelta:
			if len(event.Delta)+len(event.ReasoningDelta) > provider.MaxCompletionBytes-body.Len()-reasoning.Len() {
				return failedGeneration("protocol_error", "The Provider response exceeded the size limit.")
			}
			body.WriteString(event.Delta)
			reasoning.WriteString(event.ReasoningDelta)
			if event.Delta != "" && configuration.WebSearch == nil && configuration.MiniApp == nil {
				// Only final-answer text contributes to automatic narration.
				s.activeMu.Lock()
				if active := s.active[g.ID]; active != nil {
					active.speechBody = body.String()
				}
				s.activeMu.Unlock()
			}
			if event.FinishReason != "" {
				finishReason = event.FinishReason
			}
			s.emitGeneration(g, GenerationEvent{Type: EventDelta, Delta: event.Delta, ReasoningDelta: event.ReasoningDelta})
		case provider.EventCompleted:
			if event.FinishReason != "" {
				finishReason = event.FinishReason
			}
			if strings.TrimSpace(body.String()) == "" {
				return failedGeneration(emptyProviderResponseFailure(finishReason))
			}
			return persistence.GenerationSettlement{State: persistence.GenerationCompleted, Body: body.String(), Reasoning: reasoning.String(), Metrics: measurement.snapshot()}
		case provider.EventStopped:
			return stoppedGeneration(g.GenerationBatchID, nil)
		case provider.EventFailed:
			return failedGeneration("provider_error", "The Provider rejected the generation request.")
		default:
			return failedGeneration("protocol_error", "The Provider returned an unknown event.")
		}
	}
}
