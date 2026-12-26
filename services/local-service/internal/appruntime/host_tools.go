package appruntime

import (
	"context"
	"errors"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

// User-mediated effects run in the trusted browser host. Admission still checks
// the enabled copy, current generation and grant in the Local Service.
func hostToolCapability(method string) (string, bool) {
	if _, ok := localmodels.ToolModel(method); ok {
		return method, true
	}
	switch method {
	case "ui.confirm", "ui.toast":
		return "", true
	case "audio.open", "camera.capture", "web.readPage", "files.open", "files.save", "speech.speak", "images.recognize", "images.generate",
		"speech.transcribe", "speech.record", "images.extractText", "images.removeBackground":
		return method, true
	case "speech.read", "speech.stop", "speech.setAutoplay", "speech.autoplay":
		return "speech.speak", true
	case "speech.stopRecording":
		return "speech.record", true
	case "images.generatePixel":
		return "images.generate", true
	case "audio.save", "media.export":
		return "files.save", true
	default:
		return "", false
	}
}

func isHostReview(method string) bool {
	if _, ok := localmodels.ToolModel(method); ok {
		return true
	}
	switch method {
	case "audio.open", "audio.save", "camera.capture", "media.export", "web.readPage", "images.recognize", "images.generate", "speech.read", "speech.setAutoplay", "speech.autoplay",
		"speech.transcribe", "speech.record", "images.generatePixel", "images.extractText", "images.removeBackground":
		return true
	default:
		return false
	}
}

// CheckHostReview binds a reviewed request to the settings active at approval.
func (s *Service) CheckHostReview(id string, generation, revision uint64, method string) error {
	_, err := s.ReviewedHostApp(id, generation, revision, method)
	return err
}

func (s *Service) ReviewedHostApp(id string, generation, revision uint64, method string) (Installed, error) {
	if !isHostReview(method) {
		return Installed{}, errors.New("Unsupported host operation.")
	}
	capability, _ := hostToolCapability(method)
	app, err := s.Check(id, generation, capability)
	if err != nil {
		return Installed{}, err
	}
	if app.Revision != revision {
		return Installed{}, errors.New("App settings changed. Reopen the request.")
	}
	if method == "speech.autoplay" && !app.SpeechAutoplay {
		return Installed{}, errors.New("Automatic reading is turned off for this app copy.")
	}
	return app, nil
}

func (s *Service) SetSpeechAutoplay(ctx context.Context, id string, generation, revision uint64, enabled bool) error {
	s.Store.Changes.Lock()
	defer s.Store.Changes.Unlock()
	if _, err := s.ReviewedHostApp(id, generation, revision, "speech.setAutoplay"); err != nil {
		return err
	}
	if err := s.Store.SetSpeechAutoplay(id, enabled); err != nil {
		return err
	}
	if !enabled && s.Chat != nil {
		s.Chat.RevokeBrowserAppSpeech(ctx, id)
	}
	return nil
}

func pixelModel(id string) (localmodels.Model, error) {
	model, err := localmodels.Lookup(id)
	if err != nil || model.Role != "text_to_image" || model.SpriteSize <= 0 {
		return localmodels.Model{}, errors.New("Choose a pixel model in Cove first.")
	}
	return model, nil
}

func (s *Service) SetPixelModel(id string, generation, revision uint64, model string, approvalRevision uint64) (uint64, error) {
	s.Store.Changes.Lock()
	defer s.Store.Changes.Unlock()
	if _, err := s.ReviewedHostApp(id, generation, revision, "images.generatePixel"); err != nil {
		return 0, err
	}
	if model != "" {
		if _, err := pixelModel(model); err != nil {
			return 0, err
		}
	}
	return s.Store.SetPixelModel(id, model, approvalRevision)
}

func (s *Service) ApprovedPixelModel(id string, generation, revision uint64) (localmodels.Model, uint64, error) {
	app, err := s.ReviewedHostApp(id, generation, revision, "images.generatePixel")
	if err != nil {
		return localmodels.Model{}, 0, err
	}
	model, err := pixelModel(app.PixelModelID)
	return model, app.PixelModelRevision, err
}
