package appruntime

import "errors"

// User-mediated effects run in the trusted browser host. Admission still checks
// the enabled copy, current generation and grant in the Local Service.
func hostToolCapability(method string) (string, bool) {
	switch method {
	case "ui.confirm", "ui.toast":
		return "", true
	case "files.open", "files.save", "speech.speak", "images.recognize", "images.generate",
		"speech.transcribe", "images.extractText", "images.removeBackground":
		return method, true
	case "speech.read", "speech.stop":
		return "speech.speak", true
	default:
		return "", false
	}
}

func isHostReview(method string) bool {
	switch method {
	case "images.recognize", "images.generate", "speech.read", "speech.transcribe", "images.extractText", "images.removeBackground":
		return true
	default:
		return false
	}
}

// CheckHostReview binds a reviewed request to the settings active at approval.
func (s *Service) CheckHostReview(id string, generation, revision uint64, method string) error {
	if !isHostReview(method) {
		return errors.New("Unsupported host operation.")
	}
	capability, _ := hostToolCapability(method)
	app, err := s.Check(id, generation, capability)
	if err != nil {
		return err
	}
	if app.Revision != revision {
		return errors.New("App settings changed. Reopen the request.")
	}
	return nil
}
