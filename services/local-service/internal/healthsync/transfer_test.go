package healthsync

import (
	"crypto/ed25519"
	"crypto/rand"
	"net"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/ssh"
)

func TestEarlyDiscardFencesOnlyTheMatchingStart(t *testing.T) {
	var m Manager
	s := Session{Owner: "browser", Instance: "diary", Request: "first", Revision: 1, Generation: 1}
	path := filepath.Join(t.TempDir(), "identity")
	network := &net.IPNet{IP: net.IPv4(127, 0, 0, 1), Mask: net.CIDRMask(32, 32)}
	defer m.Revoke(s.Instance)
	// The cleanup request reaches the lifecycle lock first.
	_, _ = m.Finish(s, false, 0)
	if _, err := m.start(s, path, network, 0, false); err == nil {
		t.Fatal("late start reopened an already discarded receiver")
	}
	next := s
	next.Request = "second"
	if _, err := m.start(next, path, network, 0, false); err != nil {
		t.Fatal(err)
	}
	_, _ = m.Finish(s, false, 0)
	if _, err := m.Status(next); err != nil {
		t.Fatal("stale cleanup affected the next receiver")
	}
	m.Revoke(s.Instance)
	other := s
	other.Owner = "another browser"
	if _, err := m.start(other, path, network, 0, false); err != nil {
		t.Fatal(err)
	}
}

func TestDiscardHistoryIsBoundedAndExpires(t *testing.T) {
	var m Manager
	s := Session{Owner: "browser", Instance: "diary", Request: "request"}
	for i := range 300 {
		s.Generation = uint64(i)
		_, _ = m.Finish(s, false, 0)
	}
	if len(m.discarded) != 256 || !time.Now().Before(m.discarded[s]) {
		t.Fatal("discard history did not retain a bounded set of recent requests")
	}
	m.discarded[s] = time.Now().Add(-time.Second)
	_, _ = m.Finish(s, false, 0)
	if !time.Now().Before(m.discarded[s]) {
		t.Fatal("expired discard prevented recording a new cancellation")
	}
}

func TestTransferReviewAndCancellation(t *testing.T) {
	m := &Manager{}
	session := Session{Instance: "one", Owner: "test", Request: "one"}
	path := filepath.Join(t.TempDir(), "identity")
	start := func() Pairing {
		pair, err := m.start(session, path, &net.IPNet{IP: net.IPv4(127, 0, 0, 1), Mask: net.CIDRMask(32, 32)}, 0, false)
		if err != nil {
			t.Fatal(err)
		}
		return pair
	}
	first := start()
	if _, err := m.Finish(Session{Instance: "other"}, true, 0); err == nil {
		t.Fatal("wrong owner accepted")
	}
	r := &receiver{inbox: m.pending}
	now := time.Now()
	for _, msg := range []string{summary(now.Format(time.DateOnly), "1234", "-"), summary(now.Format(time.DateOnly), "1234", "-"), summary("unknown", "-", "66"), `{"schema":"cove.health/1","day":"unknown","km":2.5,"minutes":"40","active":"150"}`} {
		if err := r.save(t.Context(), msg, now); err != nil {
			t.Fatal(err)
		}
	}
	for _, msg := range []string{`{"schema":"cove.health/1","photo":"bad"}`, `{"schema":"cove.health/1","minutes":1441}`, `{"schema":"cove.health/1","km":"NaN"}`} {
		if err := r.save(t.Context(), msg, now); err == nil {
			t.Fatal("invalid measurement accepted")
		}
	}
	if _, err := m.Status(Session{Instance: "other"}); err == nil {
		t.Fatal("wrong owner read status")
	}
	progress, err := m.Status(session)
	if err != nil || len(progress.Fields) != 5 || progress.Fields[0] != "steps" {
		t.Fatal("unexpected progress", progress, err)
	}
	summary, err := m.Finish(session, true, progress.Receipt)
	if err != nil || !summary.Review || summary.Values["kg"] != float64(66) || summary.Values["steps"] != int64(1234) || summary.Values["km"] != 2.5 {
		t.Fatal("merge failed", err)
	}
	start()
	if err = m.pending.receive(now, false, 123, nil, nil, nil, nil, ""); err != nil {
		t.Fatal(err)
	}
	before, err := m.Status(session)
	if err != nil {
		t.Fatal(err)
	}
	if err = m.pending.receive(now, false, 456, nil, nil, nil, nil, ""); err != nil {
		t.Fatal(err)
	}
	if _, err = m.Finish(session, true, before.Receipt); err == nil {
		t.Fatal("late update bypassed approval")
	}
	second := start()
	if first.Fingerprint != second.Fingerprint {
		t.Fatal("identity changed")
	}
	m.Revoke(session.Instance)
	if _, err = m.Finish(session, true, 0); err == nil {
		t.Fatal("revoked transfer accepted")
	}
	start()
	if s, err := m.Finish(session, false, 0); err != nil || s.Values != nil {
		t.Fatal("cancel failed")
	}
}

func TestPairedShortcutTicket(t *testing.T) {
	network := &net.IPNet{IP: net.IPv4(127, 0, 0, 1), Mask: net.CIDRMask(32, 32)}
	path := filepath.Join(t.TempDir(), "identity")
	host, err := HostSigner(path)
	if err != nil {
		t.Fatal(err)
	}
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	phone, err := ssh.NewSignerFromKey(priv)
	if err != nil {
		t.Fatal(err)
	}
	m := &Manager{}
	session := Session{Instance: "test", Owner: "phone", Request: "only"}
	defer m.Revoke(session.Instance)
	var addr string
	start := func() string {
		// Reserve an ephemeral loopback port for the test receiver.
		l, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: network.IP})
		if err != nil {
			t.Fatal(err)
		}
		addr = l.Addr().String()
		port := l.Addr().(*net.TCPAddr).Port
		l.Close()
		pair, err := m.start(session, path, network, port, true)
		if err != nil || pair.Code != "" || len(pair.Ticket) < 26 || pair.Fingerprint != ssh.FingerprintSHA256(host.PublicKey()) {
			t.Fatal("missing paired handoff", err)
		}
		return pair.Ticket
	}
	send := func(user string) error {
		c, err := ssh.Dial("tcp4", addr, &ssh.ClientConfig{User: user, Auth: []ssh.AuthMethod{ssh.PublicKeys(phone)}, HostKeyCallback: ssh.FixedHostKey(host.PublicKey()), Timeout: 2 * time.Second})
		if err != nil {
			return err
		}
		defer c.Close()
		s, err := c.NewSession()
		if err != nil {
			return err
		}
		defer s.Close()
		s.Stdin = strings.NewReader(summary(time.Now().Format(time.DateOnly), "123", "-") + "\n")
		return s.Run(action)
	}
	ticket := start()
	if send("") == nil {
		t.Fatal("missing shortcut input accepted")
	}
	if send("12345678") == nil {
		t.Fatal("manual code accepted")
	}
	if p, err := m.Status(session); err != nil || p.Receipt != 0 {
		t.Fatal("invalid ticket submitted a summary")
	}
	if send(ticket) != nil {
		t.Fatal("valid shortcut failed")
	}
	if send(ticket) == nil {
		t.Fatal("replay accepted")
	}
	p, err := m.Status(session)
	if err != nil || p.Receipt != 1 {
		t.Fatal("wrong receipt")
	}
	result, err := m.Finish(session, true, p.Receipt)
	if err != nil || result.Values["steps"] != int64(123) {
		t.Fatal("approval failed")
	}
	again := start()
	if again == ticket || send(ticket) == nil || send(again) != nil {
		t.Fatal("stale or rotated ticket error")
	}
	if result, err := m.Finish(session, false, 0); err != nil || result.Values != nil {
		t.Fatal("cancellation returned measurements")
	}
}

func TestExpiredReceiverDoesNotReleaseReceipt(t *testing.T) {
	// The listener has stopped but its cleanup is still waiting on the manager lock.
	done := make(chan struct{})
	close(done)
	s := Session{Instance: "test", Request: "expired"}
	m := &Manager{session: s, done: done, stop: func() {}, pending: &inbox{
		expires: time.Now().Add(-time.Second), receipt: 1,
		summary: Summary{Day: "2026-01-01", Values: map[string]any{"steps": 17}},
	}}
	if _, err := m.Status(s); err == nil {
		t.Error("expired receipt still visible")
	}
	if result, err := m.Finish(s, true, 1); err == nil || result.Values != nil {
		t.Error("expired receipt released")
	}
}
