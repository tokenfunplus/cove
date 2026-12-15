package phoneidentity

import (
	"encoding/asn1"
	"errors"
	"net"
	"sync"
	"time"
)

type keyStore interface {
	read() ([]byte, error)
	write(data []byte, replace bool) error
}

type identityStore struct {
	mu   sync.Mutex
	keys keyStore
	now  func() time.Time
}

var local = identityStore{keys: systemKeychain{}, now: time.Now}

// Load returns the single active Mac identity. Keychain failures stop startup.
// An address change, invalid record or approaching expiry rotates the whole pair.
func Load(ip net.IP) (Identity, error) {
	return local.load(ip)
}

func (s *identityStore) load(ip net.IP) (Identity, error) {
	ip = ip.To4()
	if ip == nil || !ip.IsPrivate() {
		return Identity{}, errAddress
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	record, err := s.keys.read()
	if err != nil {
		return Identity{}, errors.New("could not read the phone HTTPS identity from Keychain")
	}
	defer clear(record)
	now := s.now()
	if len(record) > 0 && len(record) <= 4096 {
		var cached Identity
		rest, err := asn1.Unmarshal(record, &cached)
		if err == nil && len(rest) == 0 && cached.valid(ip, now) {
			return cached, nil
		}
		clear(cached.Key)
	}

	id, err := generate(ip, now)
	if err != nil {
		return Identity{}, err
	}
	// One binary record keeps the certificate pair and leaf key atomic.
	encoded, err := asn1.Marshal(id)
	defer clear(encoded)
	if err != nil || s.keys.write(encoded, record != nil) != nil {
		clear(id.Key)
		return Identity{}, errors.New("could not save the phone HTTPS identity in Keychain")
	}
	return id, nil
}
