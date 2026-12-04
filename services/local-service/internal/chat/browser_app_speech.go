package chat

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

func (service *Service) StartBrowserAppSpeech(ctx context.Context, copyID, session, text string, rate float64, modelID, voiceID string) (speech.JobStatus, error) {
	if service.speech == nil {
		return speech.JobStatus{}, errors.New("Local speech is unavailable.")
	}
	if strings.TrimSpace(text) == "" || strings.ContainsRune(text, 0) || utf8.RuneCountInString(text) > 2400 {
		return speech.JobStatus{}, errors.New("Choose up to 2,400 characters to read aloud.")
	}
	if !(rate >= 0.5 && rate <= 2) {
		return speech.JobStatus{}, errors.New("Speech rate must be between 0.5 and 2.")
	}
	reading := browserAppReading(copyID)
	return service.speech.Start(ctx, reading+"/"+session, speech.Request{
		Text: text, ModelID: modelID, VoiceID: voiceID, ConversationID: reading,
		RenderedText: true, PreserveOtherReadings: true, SpeedMultiplier: rate,
	})
}

func (service *Service) FinishBrowserAppSpeech(ctx context.Context, copyID, session, job string) ([]byte, error) {
	owner := browserAppReading(copyID) + "/" + session
	defer func() {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		_ = service.speech.Stop(cleanup, owner, job)
	}()
	return service.speech.WaitForAudio(ctx, owner, job)
}

func (service *Service) RevokeBrowserAppSpeech(ctx context.Context, copyID string) {
	if service.speech == nil {
		return
	}
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	_ = service.speech.CancelConversation(cleanup, browserAppReading(copyID))
}

func browserAppReading(copyID string) string { return "browser-app/" + copyID }
