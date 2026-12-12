package api

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf16"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
)

const captureTTL = 15 * time.Minute

type browserCapture struct {
	Version int    `json:"version"`
	ID      string `json:"id"`
	Intent  string `json:"intent"`
	Text    string `json:"text"`
	Domain  string `json:"domain"`
	URL     string `json:"url,omitempty"`
}

func (in browserCapture) valid() bool {
	id, err := uuid.Parse(in.ID)
	if err != nil || id.String() != in.ID || id == uuid.Nil || in.Version != 1 || in.Intent != "mind-map" || strings.TrimSpace(in.Text) == "" || len(utf16.Encode([]rune(in.Text))) > 12000 {
		return false
	}
	domain, err := url.Parse("https://" + in.Domain)
	if err != nil || in.Domain == "" || len(in.Domain) > 253 || in.Domain != strings.ToLower(in.Domain) || domain.Host != in.Domain || domain.Hostname() == "" || domain.Port() != "" || strings.ContainsAny(in.Domain, "/@?# %\\") {
		return false
	}
	if in.URL == "" {
		return true
	}
	link, err := url.Parse(in.URL)
	return err == nil && (link.Scheme == "http" || link.Scheme == "https") && link.Hostname() == domain.Hostname() && link.User == nil && !strings.ContainsAny(in.URL, "?#\\") && len(in.URL) <= 8192
}

type captureReceipt struct {
	ID           string          `json:"id"`
	Status       string          `json:"status"`
	Conversation string          `json:"conversation_id,omitempty"`
	Capture      *browserCapture `json:"capture,omitempty"`
}

type pendingCapture struct {
	captureReceipt
	scope               string
	fingerprint         [32]byte
	proof, session      string
	opening             bool
	proofExpiry, expiry time.Time
	timer               *time.Timer
}

type captureBroker struct {
	mu    sync.Mutex
	items map[string]*pendingCapture
	now   func() time.Time
	open  func(context.Context, string) error
}

func newCaptureBroker(now func() time.Time) captureBroker {
	if now == nil {
		now = time.Now
	}
	return captureBroker{items: make(map[string]*pendingCapture), now: now, open: func(ctx context.Context, address string) error {
		ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		return exec.CommandContext(ctx, "/usr/bin/open", address).Run()
	}}
}

func (b *captureBroker) expireAfter(p *pendingCapture, ttl time.Duration) {
	if p.timer != nil {
		p.timer.Stop()
	}
	p.expiry = b.now().Add(ttl)
	id, deadline := p.ID, p.expiry
	p.timer = time.AfterFunc(ttl, func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		if current := b.items[id]; current != nil && current.expiry.Equal(deadline) {
			delete(b.items, id)
		}
	})
}

func (b *captureBroker) find(id string) *pendingCapture {
	p := b.items[id]
	if p != nil && !b.now().Before(p.expiry) {
		p.timer.Stop()
		delete(b.items, id)
		return nil
	}
	return p
}

func (b *captureBroker) claim(id, proof, session string) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	p := b.find(id)
	if p == nil || p.Status != "pending" || proof == "" || p.proof != proof || p.session != "" {
		return false
	}
	p.proof = ""
	p.session = session
	return true
}

func (s *Server) stageBrowserCapture(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	// Use the listener's address, never the Host supplied by the caller, for the privileged launch.
	addr, ok := r.Context().Value(http.LocalAddrContextKey).(*net.TCPAddr)
	if !ok || !addr.IP.IsLoopback() {
		writeError(w, 400, "invalid_host", "Open Cove from the Launcher before connecting.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 96<<10)
	var in browserCapture
	if decodeJSON(r, &in) != nil || !in.valid() {
		writeError(w, 400, "invalid_capture", "Review the source and select up to 12,000 characters.")
		return
	}
	data, _ := json.Marshal(in)
	fingerprint := sha256.Sum256(data)
	b := &s.captures
	b.mu.Lock()
	p := b.find(in.ID)
	if p == nil {
		pending := 0
		for _, item := range b.items {
			if item.Status == "pending" {
				pending++
			}
		}
		if pending >= 32 || len(b.items) >= 256 {
			b.mu.Unlock()
			writeError(w, 429, "capture_busy", "Finish a pending selection and try again.")
			return
		}
		p = &pendingCapture{captureReceipt: captureReceipt{ID: in.ID, Status: "pending", Capture: &in}, scope: grant.ConversationID, fingerprint: fingerprint}
		b.items[in.ID] = p
		b.expireAfter(p, captureTTL)
	} else if p.scope != grant.ConversationID || p.fingerprint != fingerprint {
		b.mu.Unlock()
		writeError(w, 409, "capture_changed", "This selection has already been delivered with different content. Select it again.")
		return
	}
	if p.opening {
		b.mu.Unlock()
		writeError(w, 409, "capture_opening", "Cove is opening the review window. Try again shortly.")
		return
	}
	ack := map[string]string{"id": p.ID, "status": p.Status}
	if p.Status != "pending" || p.session != "" || (p.proof != "" && b.now().Before(p.proofExpiry)) {
		b.mu.Unlock()
		writeJSON(w, 200, ack)
		return
	}
	token, err := s.security.MintLaunchToken()
	if err != nil {
		b.mu.Unlock()
		writeError(w, 500, "launch_unavailable", "Cove could not open the selection.")
		return
	}
	p.opening = true
	p.proof, p.proofExpiry = token, b.now().Add(localsecurity.LaunchTokenTTL)
	b.mu.Unlock()
	query := url.Values{"token": {token}, "intent": {"browser-capture"}, "capture": {in.ID}}
	address := "http://127.0.0.1:" + strconv.Itoa(addr.Port) + "/launch?" + query.Encode()
	openErr := b.open(r.Context(), address)
	b.mu.Lock()
	if current := b.find(in.ID); current == p {
		p.opening = false
		if openErr != nil && p.proof == token {
			p.proof = ""
		}
	}
	b.mu.Unlock()
	if openErr != nil {
		writeError(w, 503, "launch_unavailable", "Cove could not open the review window. Try again.")
		return
	}
	writeJSON(w, 200, ack)
}

func (s *Server) ownedCapture(w http.ResponseWriter, r *http.Request) *pendingCapture {
	session, _ := localsecurity.SessionFromRequest(r)
	p := s.captures.find(r.PathValue("id"))
	if p == nil || p.session == "" || p.session != session.ID {
		writeError(w, 404, "capture_expired", "This selection has expired or belongs to another review window.")
		return nil
	}
	return p
}

func (s *Server) reviewBrowserCapture(w http.ResponseWriter, r *http.Request) {
	b := &s.captures
	b.mu.Lock()
	defer b.mu.Unlock()
	p := s.ownedCapture(w, r)
	if p == nil {
		return
	}
	if p.Status == "pending" && p.Conversation != "" && s.chat != nil {
		if _, err := s.chat.ReadConversation(r.Context(), p.Conversation); errors.Is(err, sql.ErrNoRows) {
			p.Conversation = ""
		} else if err != nil {
			writeGenerationError(w, err)
			return
		}
	}
	writeJSON(w, 200, p.captureReceipt)
}

func (s *Server) resolveBrowserCapture(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 2048)
	var in struct {
		Status       string `json:"status"`
		Conversation string `json:"conversation_id"`
	}
	if decodeJSON(r, &in) != nil || (in.Status != "bound" && in.Status != "accepted" && in.Status != "dismissed") {
		writeError(w, 400, "invalid_request", "Choose a conversation or dismiss this selection.")
		return
	}
	b := &s.captures
	b.mu.Lock()
	defer b.mu.Unlock()
	p := s.ownedCapture(w, r)
	if p == nil {
		return
	}
	if p.Status != "pending" {
		if p.Status != in.Status || p.Conversation != in.Conversation {
			writeError(w, 409, "capture_resolved", "This selection has already been reviewed.")
			return
		}
	} else {
		if p.Conversation != "" && in.Conversation != p.Conversation || in.Status == "accepted" && p.Conversation == "" {
			writeError(w, 409, "capture_destination_changed", "This selection is bound to another draft.")
			return
		}
		if in.Status == "bound" || in.Status == "accepted" {
			id, err := uuid.Parse(in.Conversation)
			if err != nil || id.String() != in.Conversation || s.chat == nil {
				writeError(w, 400, "invalid_destination", "Choose an available conversation.")
				return
			}
			if _, err = s.chat.ReadConversation(r.Context(), in.Conversation); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					p.Conversation = ""
					writeError(w, 409, "destination_removed", "The conversation was removed. Choose another conversation.")
					return
				}
				writeGenerationError(w, err)
				return
			}
			p.Conversation = in.Conversation
		}
		if in.Status != "bound" {
			p.Status = in.Status
			p.Capture = nil
			b.expireAfter(p, 30*time.Minute)
		}
	}
	reply := p.captureReceipt
	reply.Capture = nil
	writeJSON(w, 200, reply)
}
