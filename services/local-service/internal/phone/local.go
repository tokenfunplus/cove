package phone

import (
	"net"
	"os"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/phoneidentity"
	"github.com/tokenfunplus/cove/services/local-service/internal/phonepeer"
)

// Only an explicit Local HTTPS preparation may touch Keychain. Preparing is
// independent of the two-minute invitation and opens no listener.
type localSetup struct {
	preparing bool
	prepared  *preparation
	resolve   func(string) (net.IP, error)
	load      func(net.IP) (phoneidentity.Identity, error)
}

type preparation struct {
	iface, address string
	id             phoneidentity.Identity
	timer          *time.Timer
}

func (l *localSetup) address(iface string) (net.IP, error) {
	if l.resolve != nil {
		return l.resolve(iface)
	}
	return phonepeer.WiFiAddress(iface)
}

func (l *localSetup) discard() {
	if p := l.prepared; p != nil {
		p.timer.Stop()
		clear(p.id.Key)
		l.prepared = nil
	}
}

// Called with the manager locked. Never hold the lock over a Keychain prompt.
func (m *Manager) prepare(iface string) Status {
	l := &m.local
	l.discard()
	ip, err := l.address(iface)
	if err != nil {
		return Status{State: "network"}
	}
	load := l.load
	if load == nil {
		load = phoneidentity.Load
	}
	l.preparing = true
	m.mu.Unlock()
	id, err := load(ip)
	m.mu.Lock()
	l.preparing = false
	if err != nil || m.closed {
		clear(id.Key)
		return Status{State: "certificate"}
	}
	current, err := l.address(iface)
	if err != nil || !current.Equal(ip) {
		clear(id.Key)
		return Status{State: "addressChanged"}
	}
	p := &preparation{iface: iface, address: ip.String(), id: id}
	l.prepared = p
	p.timer = time.AfterFunc(15*time.Minute, func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		if l.prepared == p {
			l.discard()
		}
	})
	return Status{State: "ready", Mode: "local", Address: p.address, Certificate: id.Certificate, Fingerprint: id.Fingerprint()}
}

func (l *localSetup) config(c Control) (phonepeer.Config, string) {
	cfg := phonepeer.Config{Interface: c.Interface}
	switch c.Mode {
	case "", "standard":
		if c.Fingerprint != "" {
			return cfg, "unavailable"
		}
		l.discard()
		cfg.Origin = os.Getenv("COVE_PHONE_ORIGIN")
		if cfg.Origin == "" {
			cfg.Origin = DefaultOrigin
		}
		if !phonepeer.ValidOrigin(cfg.Origin) {
			return cfg, "unavailable"
		}
	case "local":
		p := l.prepared
		if p == nil || c.Fingerprint != p.id.Fingerprint() {
			return cfg, "certificate"
		}
		ip, err := l.address(c.Interface)
		if err != nil || c.Interface != p.iface || ip.String() != p.address {
			l.discard()
			return cfg, "addressChanged"
		}
		// Move ownership of the private key to the one-shot pipe writer.
		cfg.Local = &phonepeer.LocalTLS{Address: p.address, Leaf: p.id.Leaf, Key: p.id.Key}
		p.id.Key = nil
		l.discard()
	default:
		return cfg, "unavailable"
	}
	return cfg, ""
}
