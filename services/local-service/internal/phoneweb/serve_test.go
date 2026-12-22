package phoneweb

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
)

func TestPhoneAssets(t *testing.T) {
	for _, asset := range []struct{ name, mime string }{
		{"index.html", "text/html"},
		{"app.html", "text/html"},
		{"phone.css", "text/css"},
		{"phone.js", "application/javascript"},
		{"apps.js", "application/javascript"},
		{"tasks.js", "application/javascript"},
		{"markdown.js", "application/javascript"},
	} {
		t.Run(asset.name, func(t *testing.T) {
			data, err := os.ReadFile("assets/" + asset.name)
			if err != nil || len(data) == 0 {
				t.Fatalf("missing asset: %v", err)
			}
			headers := map[string]string{
				"Content-Type":               asset.mime + "; charset=UTF-8",
				"Content-Length":             strconv.Itoa(len(data)),
				"Content-Security-Policy":    phonePolicy,
				"Cache-Control":              "private, no-store",
				"Referrer-Policy":            "no-referrer",
				"X-Content-Type-Options":     "nosniff",
				"X-Robots-Tag":               "noindex, nofollow",
				"Cross-Origin-Opener-Policy": "same-origin",
				"Permissions-Policy":         "camera=(), microphone=(), geolocation=()",
				"X-DNS-Prefetch-Control":     "",
				"Location":                   "",
			}
			if asset.name == "index.html" {
				headers["Permissions-Policy"] = "camera=(self), microphone=(self), geolocation=()"
			}
			if asset.name == "app.html" {
				headers["Content-Security-Policy"] = appPolicy
				headers["X-DNS-Prefetch-Control"] = "off"
			}
			for _, method := range []string{http.MethodGet, http.MethodHead} {
				w := httptest.NewRecorder()
				r := httptest.NewRequest(method, "/phone/"+asset.name, nil)
				if !Serve(w, r) || w.Code != http.StatusOK {
					t.Fatalf("%s failed with status %d", method, w.Code)
				}
				for key, want := range headers {
					if got := w.Result().Header.Get(key); got != want {
						t.Errorf("%s %s = %q, want %q", method, key, got, want)
					}
				}
				if method == http.MethodHead && w.Body.Len() != 0 {
					t.Error("HEAD returned a body")
				}
				if method == http.MethodGet && !bytes.Equal(w.Body.Bytes(), data) {
					t.Error("GET did not preserve the vendored bytes")
				}
			}
		})
	}
}

func TestPhonePoliciesKeepAppIsolated(t *testing.T) {
	for policy, required := range map[string][]string{
		phonePolicy: {"script-src 'self'", "frame-src 'self'", "connect-src 'self'", "frame-ancestors 'none'"},
		appPolicy:   {"sandbox allow-scripts", "connect-src 'none'", "worker-src 'none'", "frame-src 'none'", "frame-ancestors 'self'"},
	} {
		for _, directive := range required {
			if !slices.Contains(strings.Split(policy, "; "), directive) {
				t.Errorf("missing policy directive %q", directive)
			}
		}
	}
}

func TestPhoneAssetsDeclineOtherRequests(t *testing.T) {
	// A nil writer fails the test if a declined request even touches the headers.
	for _, method := range []string{"POST", "OPTIONS", "PUT", "DELETE", "get"} {
		if Serve(nil, httptest.NewRequest(method, "/phone/index.html", nil)) {
			t.Errorf("handled %s", method)
		}
	}
	for _, path := range []string{
		"/", "/phone", "/phone/", "/phone/app.html/", "/phone/index.html?", "/phone/apps.js?x=1",
		"/phone//phone.css", "/phone/./phone.js", "/phone/../phone/index.html", "/phone/INDEX.HTML",
		"/phone/%69ndex.html", "/phone%2Fapp.html", "/phone/assets/index.html", "/phone/sync.mjs",
		"/phone/read", "/phone/offer", "/phone/poll", "/phone/answer", "/phone/close",
	} {
		for _, method := range []string{http.MethodGet, http.MethodHead} {
			if Serve(nil, httptest.NewRequest(method, path, nil)) {
				t.Errorf("handled %s %s", method, path)
			}
		}
	}
}
