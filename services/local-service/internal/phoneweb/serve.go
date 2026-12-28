// Package phoneweb serves the phone client bundled with Cove for Mac.
package phoneweb

import (
	_ "embed"
	"io"
	"net/http"
	"strconv"
)

// A reviewed CoveWeb runtime pins these assets and policies together.
//
//go:generate node sync.mjs --check
var (
	//go:embed assets/index.html
	indexHTML string
	//go:embed assets/app.html
	appHTML string
	//go:embed assets/phone.css
	phoneCSS string
	//go:embed assets/phone.js
	phoneJS string
	//go:embed assets/apps.js
	appsJS string
	//go:embed assets/tasks.js
	tasksJS string
	//go:embed assets/markdown.js
	markdownJS string
)

// Serve writes a static phone asset or returns false without touching w.
// The caller owns access checks, signaling and any error responses.
func Serve(w http.ResponseWriter, r *http.Request) bool {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return false
	}
	// Reject queries (including a bare ?) and escaped aliases. A file server
	// would also clean paths and redirect index.html away from the QR target.
	if r.URL.RequestURI() != r.URL.Path {
		return false
	}
	var body, contentType string
	policy := phonePolicy
	switch r.URL.Path {
	case "/phone/index.html":
		body, contentType = indexHTML, "text/html; charset=UTF-8"
	case "/phone/app.html":
		body, contentType = appHTML, "text/html; charset=UTF-8"
		policy = appPolicy
		w.Header().Set("X-DNS-Prefetch-Control", "off")
	case "/phone/phone.css":
		body, contentType = phoneCSS, "text/css; charset=UTF-8"
	case "/phone/phone.js":
		body, contentType = phoneJS, "application/javascript; charset=UTF-8"
	case "/phone/markdown.js":
		body, contentType = markdownJS, "application/javascript; charset=UTF-8"
	case "/phone/tasks.js":
		body, contentType = tasksJS, "application/javascript; charset=UTF-8"
	case "/phone/apps.js":
		body, contentType = appsJS, "application/javascript; charset=UTF-8"
	default:
		return false
	}
	h := w.Header()
	h.Set("Content-Type", contentType)
	h.Set("Content-Length", strconv.Itoa(len(body)))
	h.Set("Content-Security-Policy", policy)
	h.Set("Cache-Control", "private, no-store")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-Robots-Tag", "noindex, nofollow")
	h.Set("Cross-Origin-Opener-Policy", "same-origin")
	if r.URL.Path == "/phone/index.html" {
		h.Set("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()")
	} else {
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
	}
	w.WriteHeader(http.StatusOK)
	if r.Method == http.MethodGet {
		_, _ = io.WriteString(w, body)
	}
	return true
}
