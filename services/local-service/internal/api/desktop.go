package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
)

const desktopPrefix = "/api/desktop/v1/"

// Only the trusted Settings page can create a grant or revoke another app.
func (s *Server) desktopSettingsRoutes(mux *http.ServeMux, session func(http.Handler) http.Handler) {
	mux.Handle("GET /api/desktop-connections", session(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, s.desktopAccess.Connections())
	})))
	mux.Handle("POST /api/desktop-connections", session(http.HandlerFunc(s.desktopIssue)))
	mux.Handle("DELETE /api/desktop-connections/{id}", session(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.desktopAccess.Revoke(r.PathValue("id"))
		w.WriteHeader(http.StatusNoContent)
	})))
}

func desktopJSON(w http.ResponseWriter, r *http.Request, limit int64, dst any) bool {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		return false
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	return d.Decode(dst) == nil && d.Decode(new(any)) == io.EOF
}

// Canceling a request context alone does not interrupt net/http's body read.
// Limit the deadline callback to the upload and join it before using w again.
func desktopUploadJSON(w http.ResponseWriter, r *http.Request, grant localsecurity.DesktopGrant, limit int64, dst any) bool {
	controller := http.NewResponseController(w)
	interrupted := make(chan struct{})
	stop := context.AfterFunc(grant.Context, func() {
		_ = controller.SetReadDeadline(time.Now())
		close(interrupted)
	})
	valid := desktopJSON(w, r, limit, dst)
	if !stop() {
		<-interrupted
		w.Header().Set("Connection", "close")
	}
	return valid
}

func (s *Server) desktopIssue(w http.ResponseWriter, r *http.Request) {
	listener, ok := r.Context().Value(http.LocalAddrContextKey).(*net.TCPAddr)
	if !ok || !listener.IP.IsLoopback() || r.Host != listener.String() {
		writeError(w, 400, "invalid_host", "Open Cove from the Launcher before pairing.")
		return
	}
	var in struct {
		Label        string   `json:"label"`
		Capabilities []string `json:"capabilities"`
	}
	if !desktopJSON(w, r, 1024, &in) || strings.TrimSpace(in.Label) == "" || utf8.RuneCountInString(in.Label) > 64 || strings.IndexFunc(in.Label, unicode.IsControl) >= 0 {
		writeError(w, 400, "invalid_label", "Give this connection a name of up to 64 characters.")
		return
	}
	info, code, err := s.desktopAccess.Issue(strings.TrimSpace(in.Label), in.Capabilities...)
	if errors.Is(err, localsecurity.ErrDesktopCapability) {
		writeError(w, 400, "invalid_capabilities", "Choose supported desktop tools.")
		return
	}
	if errors.Is(err, localsecurity.ErrDesktopLimit) {
		writeError(w, 409, "connection_limit", "Revoke a desktop connection before adding another.")
		return
	}
	if err != nil {
		writeError(w, 500, "pairing_unavailable", "Could not create a pairing code.")
		return
	}
	writeJSON(w, 201, map[string]any{"connection": info, "code": "cove1." + strconv.Itoa(listener.Port) + "." + code})
}

func (s *Server) desktopHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST "+desktopPrefix+"pair", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Code string `json:"code"`
		}
		if !desktopJSON(w, r, 1024, &in) {
			writeError(w, 400, "invalid_request", "Send a desktop pairing code.")
			return
		}
		confirmation := r.Header.Values("X-Cove-Pair-Confirmation")
		redeem := s.desktopAccess.Redeem
		if len(confirmation) > 0 {
			if len(confirmation) != 1 || confirmation[0] != "1" {
				writeError(w, 400, "invalid_request", "Unsupported desktop pairing confirmation.")
				return
			}
			redeem = s.desktopAccess.RedeemForConfirmation
		}
		token, ok := redeem(in.Code)
		if !ok {
			writeError(w, 401, "invalid_code", "Create a new pairing code in Cove.")
			return
		}
		reply := map[string]any{"token": token}
		if len(confirmation) > 0 {
			reply["confirm"] = true
		}
		writeJSON(w, 201, reply)
	})
	mux.HandleFunc("POST "+desktopPrefix+"confirm", func(w http.ResponseWriter, r *http.Request) {
		// A chunked request has unknown length even when its body is empty.
		var first [1]byte
		if _, err := io.ReadFull(r.Body, first[:]); err != io.EOF {
			writeError(w, 400, "invalid_request", "Send a confirmation with an empty body.")
			return
		}
		if !s.desktopAccess.Confirm(desktopBearer(r)) {
			desktopDisconnected(w)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET "+desktopPrefix+"models", s.withDesktopGrant(func(w http.ResponseWriter, r *http.Request, grant localsecurity.DesktopGrant) {
		options, err := s.localChatOptions()
		if !desktopRequestActive(w, r, grant) {
			return
		}
		if err != nil {
			writeError(w, 503, "unavailable", "Could not read installed models.")
			return
		}
		writeJSON(w, 200, map[string]any{"models": options})
	}))
	mux.HandleFunc("GET "+desktopPrefix+"tools", s.withDesktopGrant(s.desktopTools))
	mux.HandleFunc("POST "+desktopPrefix+"generate", s.desktopOperation("", s.desktopGenerate))
	mux.HandleFunc("POST "+desktopPrefix+"ocr", s.desktopOperation("ocr", s.desktopOCR))
	mux.HandleFunc("POST "+desktopPrefix+"transcribe", s.desktopOperation("transcribe", s.desktopTranscribe))
	mux.HandleFunc("POST "+desktopPrefix+"speech", s.desktopOperation("speech", s.desktopSpeech))
	mux.HandleFunc("POST "+desktopPrefix+"vision", s.desktopOperation("vision", s.desktopVision))
	mux.HandleFunc("POST "+desktopPrefix+"timing", s.desktopOperation("timing", s.desktopTiming))
	mux.HandleFunc("POST "+desktopPrefix+"image", s.desktopOperation("image", s.desktopImage))
	mux.HandleFunc("POST "+desktopPrefix+"search", s.desktopOperation("search", s.desktopSearch))
	mux.HandleFunc("DELETE "+desktopPrefix+"connection", func(w http.ResponseWriter, r *http.Request) {
		if !s.desktopAccess.Disconnect(desktopBearer(r)) {
			desktopDisconnected(w)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		addr, ok := r.Context().Value(http.LocalAddrContextKey).(*net.TCPAddr)
		peer, _, err := net.SplitHostPort(r.RemoteAddr)
		if !ok || !addr.IP.IsLoopback() || r.Host != addr.String() || err != nil || !net.ParseIP(peer).IsLoopback() {
			s.writeSecurityError(w, r, localsecurity.ErrInvalidHost)
			return
		}
		if r.Header.Values("Origin") != nil || r.Header.Values("Sec-Fetch-Site") != nil || r.Header.Get("X-Cove-Desktop") != "1" {
			s.writeSecurityError(w, r, localsecurity.ErrInvalidOrigin)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

type desktopHandlerFunc func(http.ResponseWriter, *http.Request, localsecurity.DesktopGrant)

func desktopBearer(r *http.Request) string {
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok {
		return ""
	}
	return token
}

func desktopDisconnected(w http.ResponseWriter) {
	writeError(w, http.StatusUnauthorized, "disconnected", "Pair this app with Cove again.")
}

// Revocation also cancels the request context. Check the grant after observing
// cancellation so a revoked grant always gets a 401 before the stream starts.
func desktopRequestActive(w http.ResponseWriter, r *http.Request, grant localsecurity.DesktopGrant) bool {
	active := r.Context().Err() == nil
	if grant.Err() != nil {
		desktopDisconnected(w)
		return false
	}
	return active
}

func (s *Server) withDesktopGrant(next desktopHandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		grant, ok := s.desktopAccess.Authorize(desktopBearer(r))
		if !ok {
			desktopDisconnected(w)
			return
		}
		ctx, cancel := context.WithCancel(r.Context())
		defer cancel()
		stop := context.AfterFunc(grant.Context, cancel)
		defer stop()
		next(w, r.WithContext(ctx), grant)
	}
}

func (s *Server) desktopGenerate(w http.ResponseWriter, r *http.Request, grant localsecurity.DesktopGrant) {
	var in struct {
		Model  string `json:"model_id"`
		Prompt string `json:"prompt"`
	}
	// Allow two six-byte JSON escapes per code point plus the model and envelope.
	const promptLimit = 12000
	valid := desktopUploadJSON(w, r, grant, 12*promptLimit+1024, &in)
	if !desktopRequestActive(w, r, grant) {
		return
	}
	if !valid || strings.TrimSpace(in.Prompt) == "" || utf8.RuneCountInString(in.Prompt) > promptLimit {
		writeError(w, 400, "invalid_prompt", "Enter a prompt of up to 12,000 characters.")
		return
	}
	service, ok := s.chat.(interface {
		StreamLocalText(context.Context, string, string, func(string, bool) error) error
	})
	models, err := s.localChatOptions()
	if !desktopRequestActive(w, r, grant) {
		return
	}
	if err != nil || !ok {
		writeError(w, 503, "unavailable", "Local generation is unavailable.")
		return
	}
	if !slices.ContainsFunc(models, func(m localChatOption) bool { return m.ID == in.Model }) {
		writeError(w, 422, "model_unavailable", "Select an installed local chat model.")
		return
	}

	// A stream belongs to its HTTP request. Closing it cancels queued and active work.
	w.Header().Set("Content-Type", "application/x-ndjson")
	controller := http.NewResponseController(w)
	if controller.Flush() != nil {
		return
	}
	encoder := json.NewEncoder(w)
	writeEvent := func(event any) error {
		_ = controller.SetWriteDeadline(time.Now().Add(10 * time.Second))
		defer controller.SetWriteDeadline(time.Time{})
		if err := encoder.Encode(event); err != nil {
			return err
		}
		return controller.Flush()
	}
	send := func(event any) error {
		if err := grant.Err(); err != nil {
			return err
		}
		if err := r.Context().Err(); err != nil {
			return err
		}
		return writeEvent(event)
	}
	err = service.StreamLocalText(r.Context(), in.Model, in.Prompt, func(delta string, reset bool) error {
		return send(map[string]any{"type": "delta", "text": delta, "reset": reset})
	})
	if err != nil {
		err = send(map[string]string{"type": "error", "code": "generation_failed"})
	} else {
		err = send(map[string]string{"type": "done"})
	}
	// The status line is already committed. Revocation also cancels the
	// request context, but the peer can still receive a terminal error.
	if err != nil && grant.Err() != nil {
		_ = writeEvent(map[string]string{"type": "error", "code": "disconnected"})
	}
}
