package phonepeer

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/phoneidentity"
)

func TestLocalCertificateBindsTheChosenAddress(t *testing.T) {
	id, err := phoneidentity.New(net.ParseIP("192.168.2.10"))
	if err != nil {
		t.Fatal(err)
	}
	config := LocalTLS{Address: "192.168.2.10", Leaf: id.Leaf, Key: id.Key}
	if _, err := config.certificate(); err != nil {
		t.Fatal("matching pair rejected")
	}
	config.Address = "192.168.2.11"
	if _, err := config.certificate(); err == nil {
		t.Fatal("accepted a mismatched Wi-Fi address")
	}
	config.Address = "192.168.2.10"
	config.Key = nil
	if _, err := config.certificate(); err == nil {
		t.Fatal("accepted missing private key")
	}
}

func TestLocalMailboxUsesOnlyThePinnedTLSOrigin(t *testing.T) {
	ip := net.ParseIP("192.168.10.4")
	id, err := phoneidentity.New(ip)
	if err != nil {
		t.Fatal(err)
	}
	identity := LocalTLS{Address: ip.String(), Leaf: id.Leaf, Key: id.Key}
	cert, err := identity.certificate()
	if err != nil {
		t.Fatal(err)
	}
	const host = "192.168.10.4:45678"
	const origin = "https://" + host
	inv := newInvitation(origin)
	inv.client = nil // local mode cannot post to a hosted mailbox
	room := newLocalRoom(host, inv.room)
	inv.local = room
	server := httptest.NewUnstartedServer(room)
	server.TLS = &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS13}
	server.StartTLS()
	defer server.Close()
	root, err := x509.ParseCertificate(id.Certificate)
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	roots.AddCert(root)
	// Route only this test's private IP to a loopback listener. Use normal
	// certificate and name verification with just the exported trust anchor.
	client := &http.Client{Timeout: 3 * time.Second, Transport: &http.Transport{
		TLSClientConfig: &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS13},
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			if address != host {
				return nil, errPair
			}
			return (&net.Dialer{}).DialContext(ctx, "tcp4", server.Listener.Addr().String())
		},
	}}
	defer client.CloseIdleConnections()
	key := hex.EncodeToString(inv.room)
	request := func(method, path, roomID, site string, body []byte) (int, []byte) {
		req, err := http.NewRequest(method, origin+path, bytes.NewReader(body))
		if err != nil {
			t.Error("request creation failed")
			return 0, nil
		}
		if method == http.MethodPost {
			req.Header.Set("Content-Type", "application/octet-stream")
			req.Header.Set("Origin", site)
			req.Header.Set("Cove-Room", roomID)
		}
		res, err := client.Do(req)
		if err != nil {
			t.Error("TLS request failed", err)
			return 0, nil
		}
		defer res.Body.Close()
		data, err := io.ReadAll(res.Body)
		if err != nil || res.TLS == nil || len(res.TLS.VerifiedChains) == 0 || !strings.Contains(res.Header.Get("Cache-Control"), "no-store") {
			t.Error("missing TLS verification or caching policy")
		}
		return res.StatusCode, data
	}
	for _, path := range []string{"/", "/internal/control/phone", "/api/conversations", "/phone/index.html?x", "/phone/%69ndex.html", "/phone/offer", "/phone/poll", "/phone/close"} {
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			if status, _ := request(method, path, key, origin, nil); status < 400 {
				t.Fatal("unexpected route", path)
			}
		}
	}
	ctx, cancel := context.WithTimeout(t.Context(), 8*time.Second)
	defer cancel()
	ready := make(chan bool, 1)
	done := make(chan bool, 1)
	go func() {
		sdp := "a=fingerprint:sha-256 " + strings.Repeat("01:", 31) + "01\r\n"
		result, err := inv.exchange(ctx, sdp, func(link string) error {
			ready <- strings.HasPrefix(link, origin+"/phone/index.html#1.")
			return nil
		})
		done <- err == nil && result == "local answer"
	}()
	select {
	case ok := <-ready:
		if !ok {
			t.Fatal("incorrect invitation origin")
		}
	case <-ctx.Done():
		t.Fatal("invitation timeout")
	}
	for _, tc := range []struct {
		path, id, origin string
		body             []byte
	}{
		{"/phone/read", "bad", origin, nil}, {"/phone/read", key, "https://foreign.example", nil},
		{"/phone/answer", key, "", make([]byte, 64)}, {"/phone/answer", key, origin, make([]byte, 28)}, {"/phone/answer", key, origin, make([]byte, 16385)},
	} {
		if status, _ := request("POST", tc.path, tc.id, tc.origin, tc.body); status < 400 {
			t.Fatal("accepted invalid signaling")
		}
	}
	status, sealed := request("POST", "/phone/read", key, origin, nil)
	box, _ := inv.box("offer")
	offer, err := box.Open(nil, nil, sealed, nil)
	if status != 200 || err != nil || !bytes.HasPrefix(offer, []byte("a=fingerprint:")) {
		t.Fatal("invalid encrypted offer")
	}
	reply, _ := inv.box("answer")
	payload := reply.Seal(nil, nil, []byte("local answer"), nil)
	var wg sync.WaitGroup
	results := make(chan int, 4)
	for range 4 {
		wg.Go(func() { code, _ := request("POST", "/phone/answer", key, origin, payload); results <- code })
	}
	wg.Wait()
	close(results)
	wins := 0
	for code := range results {
		if code == 201 {
			wins++
		} else if code != 404 {
			t.Fatal("invalid answer status", code)
		}
	}
	if wins != 1 || !<-done {
		t.Fatal("answer was not consumed once")
	}
	if status, _ := request("POST", "/phone/read", key, origin, nil); status != 404 {
		t.Fatal("offer survived consumption")
	}
	if status, data := request("GET", "/phone/app.html", "", "", nil); status != 200 || len(data) == 0 {
		t.Fatal("app frame unavailable after pairing")
	}
}

func TestLocalRoomHostAndTransportChecks(t *testing.T) {
	room := newLocalRoom("192.168.2.3:40000", []byte("unused"))
	for _, host := range []string{"foreign.test", room.host} {
		req := httptest.NewRequest("GET", "/phone/index.html", nil)
		req.Host = host
		if host != room.host {
			req.TLS = &tls.ConnectionState{}
		}
		w := httptest.NewRecorder()
		room.ServeHTTP(w, req)
		if w.Code != 403 {
			t.Fatal("accepted foreign Host or plaintext")
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := room.exchange(ctx, []byte("fixture"), "", func(string) error { return nil }); err == nil || room.offer != nil {
		t.Fatal("retained canceled invitation")
	}
}

func TestRejoinRequiresLiveOfferAndOriginalTab(t *testing.T) {
	r := newLocalRoom("phone.test", []byte{1})
	r.previousTab = "tab"
	r.previousUntil = time.Now().Add(time.Minute).Unix()
	r.fragment = "invitation"
	request := func(key, origin string) int {
		q := httptest.NewRequest("POST", "/phone/rejoin", nil)
		q.Host = "phone.test"
		q.TLS = &tls.ConnectionState{}
		q.Header.Set("Origin", origin)
		q.Header.Set("Cove-Tab", key)
		q.Header.Set("Content-Type", "application/octet-stream")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, q)
		if w.Code == 200 && w.Body.String() != "invitation" {
			t.Fatal("missing invitation")
		}
		return w.Code
	}
	const origin = "https://phone.test"
	if request("other", origin) != 403 || request("tab", origin) != http.StatusServiceUnavailable {
		t.Fatal("inactive invitation must remain retryable only for the previous tab")
	}
	r.offer = []byte{0}
	if request("other", origin) != 403 || request("tab", "https://other.test") != 403 || request("tab", origin) != 200 || request("tab", origin) != 403 {
		t.Fatal("return not scoped or consumed")
	}
	r.previousTab = "tab"
	r.previousUntil = 0
	if request("tab", origin) != 403 {
		t.Fatal("expired")
	}
}
