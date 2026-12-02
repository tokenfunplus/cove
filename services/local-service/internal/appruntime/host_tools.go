package appruntime

import "errors"

// User-mediated effects run in the trusted browser host. Admission still checks
// the enabled copy, current generation and grant in the Local Service.
func hostToolCapability(method string) (string, bool) {
	switch method {
	case "ui.confirm", "ui.toast":
		return "", true
	case "files.open", "files.save", "speech.speak", "images.recognize", "images.generate":
		return method, true
	case "speech.stop":
		return "speech.speak", true
	default:
		return "", false
	}
}

// CheckImageAccess binds recognition and generation to the settings the user reviewed.
func (s *Service) CheckImageAccess(id string, generation, revision uint64, method string) error {
	if method != "images.recognize" && method != "images.generate" {
		return errors.New("Unsupported image operation.")
	}
	app, err := s.Check(id, generation, method)
	if err != nil {
		return err
	}
	if app.Revision != revision {
		return errors.New("App settings changed. Reopen the image request.")
	}
	return nil
}
