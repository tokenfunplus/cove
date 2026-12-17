package phonepeer

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"golang.org/x/time/rate"
)

func TestLocalRestartRequiresOriginalChannel(t *testing.T) {
	room := newLocalRoom("127.0.0.1:1234", []byte("room"))
	room.recovery = "test-only"
	const base = "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=fingerprint:sha-256 "
	first := base + strings.Repeat("ab", 32) + "\r\n"
	next := first + "a=ice-ufrag:new\r\n"
	calls := 0
	post := func(token, epoch, sdp string, code int) {
		t.Helper()
		r := httptest.NewRequest("POST", "https://"+room.host+"/phone/restart", strings.NewReader(sdp))
		r.RequestURI = r.URL.Path
		r.URL.Scheme, r.URL.Host = "", ""
		r.Header.Set("Origin", "https://"+room.host)
		r.Header.Set("Content-Type", "application/octet-stream")
		r.Header.Set("Cove-Room", room.id)
		r.Header.Set("Cove-Recovery", token)
		r.Header.Set("Cove-Epoch", epoch)
		w := httptest.NewRecorder()
		room.ServeHTTP(w, r)
		if w.Code != code || (code == http.StatusOK && w.Body.String() != "answer") {
			t.Fatalf("got %d, want %d", w.Code, code)
		}
	}
	post(room.recovery, "1", first, 403)
	room.restart = &iceRestart{pin: phonePin(first), limit: rate.NewLimiter(rate.Inf, 2), answer: func(string) (string, error) {
		calls++
		return "answer", nil
	}}
	post("", "1", first, 403)
	post("wrong", "1", first, 403)
	post(room.recovery, "1", base+strings.Repeat("cd", 32), 403)
	post(room.recovery, "1", first+"a=fingerprint:sha-256 "+strings.Repeat("cd", 32), 403)
	post(room.recovery, "1", first+"a=candidate:invalid\r\n", 403)
	post(room.recovery, "1", first+"m=audio 9 RTP/AVP 0\r\n", 403)
	post(room.recovery, "2", first, 409)
	post(room.recovery, "1", first, 200)
	post(room.recovery, "1", first, 200)
	post(room.recovery, "1", next, 409)
	post(room.recovery, "2", next, 200)
	post(room.recovery, "1", first, 409)
	if calls != 2 || room.offer != nil || len(room.answer) != 0 {
		t.Fatal("restart reopened the mailbox or renegotiated twice")
	}
}
