package phonepeer

import (
	"context"
	"encoding/hex"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/pion/webrtc/v4"
	"golang.org/x/time/rate"
)

func phoneDescription(sdp string) bool {
	return !strings.Contains(strings.ToLower(sdp), "a=candidate:") &&
		strings.Count(sdp, "\nm=") == 1 && strings.Contains(sdp, "\nm=application ")
}

func phonePin(sdp string) string {
	var pin string
	for line := range strings.SplitSeq(strings.ToLower(sdp), "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "a=fingerprint:") {
			continue
		}
		value, ok := strings.CutPrefix(line, "a=fingerprint:sha-256 ")
		value = strings.ReplaceAll(value, ":", "")
		if _, err := hex.DecodeString(value); !ok || err != nil || len(value) != 64 || (pin != "" && pin != value) {
			return ""
		}
		pin = value
	}
	return pin
}

// Only the approved channel receives the recovery token. A restart updates ICE
// on that same peer. It cannot create a channel or reopen the QR mailbox.
type iceRestart struct {
	mu                    sync.Mutex
	pin                   string
	limit                 *rate.Limiter
	answer                func(string) (string, error)
	seq                   uint64
	lastOffer, lastAnswer string
}

func (room *localRoom) enableRestart(ctx context.Context, pc *webrtc.PeerConnection, dc *webrtc.DataChannel, original string) {
	room.mu.Lock()
	defer room.mu.Unlock()
	room.restart = &iceRestart{pin: phonePin(original), limit: rate.NewLimiter(rate.Every(5*time.Second), 2), answer: func(sdp string) (string, error) {
		if ctx.Err() != nil || dc.ReadyState() != webrtc.DataChannelStateOpen {
			return "", errPair
		}
		if err := pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeOffer, SDP: sdp}); err != nil {
			return "", err
		}
		answer, err := pc.CreateAnswer(nil)
		if err != nil {
			return "", err
		}
		gathered := webrtc.GatheringCompletePromise(pc)
		if err = pc.SetLocalDescription(answer); err != nil {
			return "", err
		}
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-time.After(6 * time.Second):
			return "", errPair
		case <-gathered:
			return pc.LocalDescription().SDP, nil
		}
	}}
}

func (s *iceRestart) serve(w http.ResponseWriter, r *http.Request, offer string) {
	seq, err := strconv.ParseUint(r.Header.Get("Cove-Epoch"), 10, 64)
	if s == nil || err != nil || seq == 0 || s.pin == "" || !phoneDescription(offer) || phonePin(offer) != s.pin {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	// A mobile browser can lose the HTTPS reply. An exact retry must not
	// rotate ICE credentials a second time or replay an older offer.
	switch {
	case seq == s.seq && offer == s.lastOffer:
	case seq == s.seq+1 && offer != s.lastOffer:
		if !s.limit.Allow() {
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		answer, err := s.answer(offer)
		if err != nil {
			w.WriteHeader(http.StatusGone)
			return
		}
		s.seq, s.lastOffer, s.lastAnswer = seq, offer, answer
	default:
		w.WriteHeader(http.StatusConflict)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	_, _ = w.Write([]byte(s.lastAnswer))
}
