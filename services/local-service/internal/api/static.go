package api

import (
	"io/fs"
	"net/http"
	"strings"

	"github.com/tokenfunplus/cove/services/local-service/internal/webassets"
)

func (server *Server) shell(writer http.ResponseWriter, request *http.Request) {
	server.writeStaticHeaders(writer, request)
	if server.browserAppsRuntime != nil {
		writer.Header().Set("Content-Security-Policy", strings.Replace(writer.Header().Get("Content-Security-Policy"), "frame-src https://cloud-stg.near.ai ", "frame-src https://cloud-stg.near.ai http://"+request.Host+"/browser-app-container/ ", 1))
	}

	server.serveEmbeddedFile(writer, request, "index.html")
}

func (server *Server) assets(writer http.ResponseWriter, request *http.Request) {
	server.writeStaticHeaders(writer, request)

	path := strings.TrimPrefix(request.URL.Path, "/assets/")
	if path == "" || strings.Contains(path, "..") {
		http.NotFound(writer, request)
		return
	}
	if path == "diagram.html" {
		// The opaque frame needs inline SVG styles for Mermaid's layout.
		writer.Header().Del("X-Frame-Options")
		writer.Header().Set("Content-Security-Policy", "sandbox allow-scripts; default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
	} else if path == "diagram.js" || (strings.HasPrefix(path, "chunk-") && strings.HasSuffix(path, ".js")) {
		// Sandboxed module imports have an opaque origin.
		writer.Header().Set("Vary", "Origin")
		if request.Header.Get("Origin") == "null" {
			writer.Header().Set("Access-Control-Allow-Origin", "null")
		}
	}
	server.serveEmbeddedFile(writer, request, "assets/"+path)
}

func (server *Server) serveEmbeddedFile(writer http.ResponseWriter, request *http.Request, path string) {
	contents, err := fs.ReadFile(webassets.Files(), path)
	if err != nil {
		http.NotFound(writer, request)
		return
	}
	if strings.HasSuffix(path, ".html") {
		writer.Header().Set("Content-Type", "text/html; charset=utf-8")
	} else if strings.HasSuffix(path, ".js") {
		writer.Header().Set("Content-Type", "text/javascript; charset=utf-8")
	} else if strings.HasSuffix(path, ".css") {
		writer.Header().Set("Content-Type", "text/css; charset=utf-8")
	} else if strings.HasSuffix(path, ".svg") {
		writer.Header().Set("Content-Type", "image/svg+xml")
	} else if strings.HasSuffix(path, ".txt") {
		writer.Header().Set("Content-Type", "text/plain; charset=utf-8")
	}
	_, _ = writer.Write(contents)
}

func (server *Server) writeStaticHeaders(writer http.ResponseWriter, request *http.Request) {
	// The bundled dstack verifier compiles WebAssembly. Only fixed attestation
	// origins can supply collateral. NearAI requests use the local proxy.
	writer.Header().Set("Content-Security-Policy", "default-src 'self'; base-uri 'none'; connect-src 'self' https://pccs.phala.network https://kdsintf.amd.com https://nras.attestation.nvidia.com; form-action 'self'; frame-src https://cloud-stg.near.ai http://"+request.Host+"/assets/diagram.html; frame-ancestors 'none'; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'")
	writer.Header().Set("Referrer-Policy", "no-referrer")
	writer.Header().Set("X-Content-Type-Options", "nosniff")
	writer.Header().Set("X-Frame-Options", "DENY")
}
