package chat

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

// SynthesizeDesktopSpeech uses an explicit local model and a grant-specific
// owner. It cannot inherit the cloud destination of a Chat reading.
func (s *Service) SynthesizeDesktopSpeech(ctx context.Context, grant, modelID, language, text string) ([]byte, error) {
	model, err := speech.Lookup(modelID)
	if s.speech == nil || grant == "" || err != nil || !model.Supports(language) || strings.TrimSpace(text) == "" || utf8.RuneCountInString(text) > 480 || strings.ContainsRune(text, 0) {
		return nil, errors.New("Invalid local narration request.")
	}
	owner := "desktop/" + grant
	job, err := s.speech.Start(ctx, owner, speech.Request{ConversationID: owner, ModelID: modelID, Language: language, Text: text, AbsoluteSpeed: 1, RenderedText: true, PreserveOtherReadings: true})
	if err != nil {
		return nil, err
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		_ = s.speech.Stop(cleanup, owner, job.ID)
	}()
	return s.speech.WaitForAudio(ctx, owner, job.ID)
}
