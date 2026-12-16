package chat

import (
	"context"
	"encoding/base64"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

func appImageParameters(modelID string) provider.GenerationParameters {
	maxTokens := 512
	params := provider.GenerationParameters{MaxTokens: &maxTokens}
	if modelID == localmodels.SmolVLMID {
		// Favor consistent labels across repeated App scans of the same image.
		temperature := 0.0
		params.Temperature = &temperature
	}
	return params
}

// RecognizeLocalImage answers a foreground App request without creating a conversation.
func (service *Service) RecognizeLocalImage(ctx context.Context, modelID, prompt string, png []byte) (string, error) {
	model, err := localmodels.Lookup(modelID)
	if err != nil || model.Projector == nil || service.localModels == nil {
		return "", errors.New("Choose an installed image recognition model.")
	}
	prompt = strings.TrimSpace(prompt)
	if prompt == "" || strings.ContainsRune(prompt, 0) || utf8.RuneCountInString(prompt) > 1000 {
		return "", errors.New("Enter an image question of up to 1,000 characters.")
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	image, err := documents.ParsePNG(ctx, documents.Input{Name: "image.png", Data: png})
	if err != nil {
		return "", err
	}
	profile := service.localModels.Profile()
	profile.Model = modelID
	router := localmodels.RoutedProvider{Local: service.localModels}
	stream, err := router.Stream(ctx, provider.CompletionInput{
		Profile:              profile,
		Messages:             []provider.ProviderMessage{{Role: "user", Content: prompt, PNGImages: []string{base64.StdEncoding.EncodeToString(image.Data)}}},
		GenerationParameters: appImageParameters(modelID),
	})
	if err != nil {
		return "", err
	}
	defer stream.Close()
	var answer strings.Builder
	for {
		event, err := stream.Recv(ctx)
		if err != nil {
			return "", err
		}
		switch event.Type {
		case provider.EventDelta:
			if event.Reset {
				answer.Reset()
			}
			if answer.Len()+len(event.Delta) > 64<<10 {
				return "", errors.New("The image answer is too long.")
			}
			answer.WriteString(event.Delta)
		case provider.EventCompleted:
			text := strings.TrimSpace(answer.String())
			if text == "" {
				return "", errors.New("The local model returned no image description.")
			}
			return text, nil
		case provider.EventFailed, provider.EventStopped:
			return "", errors.New("Local image recognition did not finish.")
		}
	}
}
