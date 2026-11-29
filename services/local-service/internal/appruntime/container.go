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
	raw, _ := assets.ReadFile("assets/cove-sdk.js")
	_, _ = w.Write(raw)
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
