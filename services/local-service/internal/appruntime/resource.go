package appruntime

import (
	"bytes"
	"encoding/base64"
	"io"
	"mime"
	"net/http"
	"path"
	"strings"
	"time"
)

// ServeAppResource uses the same release-scoped policy for installed and preview
// Apps. The response sandbox also covers direct HTML and SVG navigation.
func ServeAppResource(w http.ResponseWriter, r *http.Request, prefix, name string, raw []byte, hasWasm bool) {
	origin := "http://" + r.Host
	resource := origin + prefix
	scripts := "'unsafe-inline' "
	if hasWasm {
		scripts += "'wasm-unsafe-eval' "
	}
	csp := "sandbox allow-scripts; default-src 'none'; script-src " + scripts + resource + " " + origin + "/cove-sdk.js; style-src 'unsafe-inline' " + resource + "; img-src " + resource + " data:; font-src " + resource + "; media-src " + resource + "; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors " + origin
	w.Header().Set("Content-Security-Policy", csp)
	w.Header().Set("Access-Control-Allow-Origin", "*")
	ServeResourceContent(w, r, name, raw)
}

// ServeResourceContent preserves byte-range requests for packaged audio.
func ServeResourceContent(w http.ResponseWriter, r *http.Request, name string, raw []byte) {
	ext := path.Ext(name)
	if strings.EqualFold(ext, ".mp3") {
		w.Header().Set("Content-Type", "audio/mpeg")
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(raw))
		return
	}
	if strings.EqualFold(ext, ".wasm") {
		// A local ES module import works under script-src without granting fetch
		// or opening connect-src. No filenames or unescaped bytes enter the script.
		if r.URL.RawQuery == "cove-bytes" {
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			_, _ = io.WriteString(w, "export default '")
			encoder := base64.NewEncoder(base64.StdEncoding, w)
			_, _ = encoder.Write(raw)
			_ = encoder.Close()
			_, _ = io.WriteString(w, "';\n")
			return
		}
		w.Header().Set("Content-Type", "application/wasm")
	} else {
		w.Header().Set("Content-Type", mime.TypeByExtension(ext))
	}
	_, _ = w.Write(raw)
}
