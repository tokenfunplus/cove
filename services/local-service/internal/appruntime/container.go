package appruntime

import "net/http"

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
