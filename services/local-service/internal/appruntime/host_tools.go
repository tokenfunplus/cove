package appruntime

// User-mediated effects run in the trusted browser host. Admission still checks
// the enabled copy, current generation and grant in the Local Service.
func hostToolCapability(method string) (string, bool) {
	switch method {
	case "ui.confirm", "ui.toast":
		return "", true
	case "files.open", "files.save", "speech.speak":
		return method, true
	case "speech.stop":
		return "speech.speak", true
	default:
		return "", false
	}
}
