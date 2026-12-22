package phone

import (
	"bytes"
	"encoding/json"
	"errors"
	"net"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/phoneidentity"
)

func localManager(t *testing.T) (*Manager, *net.IP) {
	t.Helper()
	ip := net.ParseIP("192.168.10.8")
	m := &Manager{local: localSetup{
		resolve: func(iface string) (net.IP, error) {
			if iface != "en1" {
				return nil, errors.New("not Wi-Fi")
			}
			return ip, nil
		},
		load: phoneidentity.New,
	}}
	t.Cleanup(m.Close)
	return m, &ip
}

func TestLocalSetupAndStandardAreSeparate(t *testing.T) {
	m, ip := localManager(t)
	t.Setenv("COVE_PHONE_ORIGIN", "https://custom.example")
	request := Control{Action: "prepare", Mode: "local", Interface: "en1"}
	ready := m.Control(request)
	if ready.State != "ready" || ready.Mode != "local" || ready.Attempt != "" || ready.URL != "" || ready.Address != ip.String() || ready.Fingerprint == "" || m.current != nil {
		t.Fatal("preparing the certificate created an invitation or omitted setup details")
	}
	id := m.local.prepared.id
	if !bytes.Equal(ready.Certificate, id.Certificate) || ready.Fingerprint != id.Fingerprint() {
		t.Fatal("wrong certificate")
	}
	encoded, err := json.Marshal(ready)
	if err != nil {
		t.Fatal(err)
	}
	for _, secret := range [][]byte{id.Leaf, id.Key} {
		value, _ := json.Marshal(secret)
		if bytes.Contains(encoded, value) {
			t.Fatal("private pipe data reached Launcher")
		}
	}
	start := Control{Mode: "local", Interface: "en1", Fingerprint: "other"}
	if _, failure := m.local.config(start); failure != "certificate" {
		t.Fatal("accepted a different fingerprint")
	}
	start.Fingerprint = ready.Fingerprint
	cfg, failure := m.local.config(start)
	if failure != "" || cfg.Local == nil || cfg.Origin != "" || cfg.Local.Address != ready.Address || !bytes.Equal(cfg.Local.Key, id.Key) || m.local.prepared != nil {
		t.Fatal("local mode used wrong transport")
	}
	clear(cfg.Local.Key)
	if _, failure := m.local.config(start); failure != "certificate" {
		t.Fatal("reused setup")
	}
	for _, mode := range []string{"", "standard"} {
		cfg, failure = m.local.config(Control{Mode: mode, Interface: "en1"})
		if failure != "" || cfg.Local != nil || cfg.Origin != "https://custom.example" {
			t.Fatal("lost configured hosted origin")
		}
	}
	t.Setenv("COVE_PHONE_ORIGIN", "")
	cfg, failure = m.local.config(Control{Mode: "standard", Interface: "en1"})
	if failure != "" || cfg.Origin != DefaultOrigin {
		t.Fatal("wrong default mode")
	}
	if _, failure := m.local.config(Control{Mode: "unknown"}); failure == "" {
		t.Fatal("accepted unknown mode")
	}
	if _, failure := m.local.config(Control{Mode: "standard", Fingerprint: "stale"}); failure == "" {
		t.Fatal("silently changed to hosted mode")
	}
}

func TestLocalSetupAddressChangeAndPromptCancellation(t *testing.T) {
	m, ip := localManager(t)
	request := Control{Action: "prepare", Mode: "local", Interface: "en1"}
	ready := m.Control(request)
	if ready.State != "ready" {
		t.Fatal("setup failed")
	}
	key := m.local.prepared.id.Key
	*ip = net.ParseIP("192.168.10.9")
	if _, failure := m.local.config(Control{Mode: "local", Interface: "en1", Fingerprint: ready.Fingerprint}); failure != "addressChanged" || m.local.prepared != nil || !bytes.Equal(key, make([]byte, len(key))) {
		t.Fatal("IP change did not clear setup")
	}
	blocked, release := make(chan struct{}), make(chan struct{})
	m.local.load = func(ip net.IP) (phoneidentity.Identity, error) {
		close(blocked)
		<-release
		return phoneidentity.New(ip)
	}
	done := make(chan Status, 1)
	go func() { done <- m.Control(request) }()
	select {
	case <-blocked:
	case <-time.After(time.Second):
		t.Fatal("load did not start")
	}
	if m.Control(request).State != "busy" {
		t.Fatal("repeated Keychain prompt")
	}
	m.Close()
	close(release)
	if (<-done).State == "ready" || m.local.prepared != nil {
		t.Fatal("shutdown retained late identity")
	}
}

func TestLocalPreparationFailsClosed(t *testing.T) {
	m, _ := localManager(t)
	m.local.load = func(net.IP) (phoneidentity.Identity, error) { return phoneidentity.Identity{}, errors.New("denied") }
	for _, tc := range []struct{ mode, iface, want string }{
		{"standard", "en1", "unavailable"}, {"local", "lo0", "network"}, {"local", "en1", "certificate"},
	} {
		got := m.Control(Control{Action: "prepare", Mode: tc.mode, Interface: tc.iface})
		if got.State != tc.want || got.Attempt != "" || got.URL != "" || m.local.prepared != nil {
			t.Fatal("unexpected fallback", tc.want)
		}
	}
}

func TestWiFiInterruptionDoesNotPermitAddressChanges(t *testing.T) {
	state := "network"
	s := session{networkState: func() string { return state }}
	if s.networkFailure(false) != "network" || s.networkFailure(true) != "" {
		t.Fatal("only approved channels can wait for Wi-Fi")
	}
	state = ""
	if s.networkFailure(true) != "" {
		t.Fatal("original interface did not recover")
	}
	state = "addressChanged"
	if s.networkFailure(true) != state || s.networkFailure(false) != state {
		t.Fatal("accepted a replacement Wi-Fi address")
	}
}
