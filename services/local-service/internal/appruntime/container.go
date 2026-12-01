package appruntime

import (
	"net/http"
	"net/url"
	"strings"
)

func ServeSDK(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
	_, _ = w.Write(sdkSource())
}
func ServeContainerScript(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
	raw, _ := assets.ReadFile("assets/container.js")
	_, _ = w.Write(raw)
}

// Escape every segment so percent signs and Unicode remain literal filenames.
func EncodeResourcePath(name string) string {
	segments := strings.Split(name, "/")
	for i := range segments {
		segments[i] = url.PathEscape(segments[i])
	}
	return strings.Join(segments, "/")
}

// These deny optional powerful browser features. They are not a WebRTC or
// process-isolation boundary; only trusted application code is supported.
func SetIsolationHeaders(w http.ResponseWriter) {
	w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), display-capture=(), clipboard-read=(), clipboard-write=()")
	w.Header().Set("X-DNS-Prefetch-Control", "off")
}

func sdkSource() []byte {
	raw, _ := assets.ReadFile("assets/cove-sdk.js")
	return []byte(strings.ReplaceAll(string(raw), "__COVE_HOST_VERSION__", HostVersion()))
}
