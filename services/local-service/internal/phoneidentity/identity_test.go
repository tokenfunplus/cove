package phoneidentity

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/asn1"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestIdentityForOneAddress(t *testing.T) {
	ip := net.ParseIP("192.168.12.4")
	id, err := New(ip)
	if err != nil {
		t.Fatal(err)
	}
	root, err := x509.ParseCertificate(id.Certificate)
	if err != nil {
		t.Fatal(err)
	}
	leaf, err := x509.ParseCertificate(id.Leaf)
	if err != nil {
		t.Fatal(err)
	}
	if !root.IsCA || !root.MaxPathLenZero || root.KeyUsage != x509.KeyUsageCertSign ||
		!root.PermittedDNSDomainsCritical || len(root.PermittedIPRanges) != 1 || root.PermittedIPRanges[0].String() != "192.168.12.4/32" ||
		root.CheckSignatureFrom(root) != nil || leaf.CheckSignatureFrom(root) != nil ||
		len(root.SubjectKeyId) == 0 || !bytes.Equal(root.SubjectKeyId, leaf.AuthorityKeyId) {
		t.Fatal("issuer lacks the expected constraints or signatures")
	}
	if leaf.IsCA || len(leaf.IPAddresses) != 1 || leaf.VerifyHostname(ip.String()) != nil ||
		leaf.VerifyHostname("192.168.12.5") == nil || leaf.VerifyHostname("localhost") == nil ||
		len(leaf.ExtKeyUsage) != 1 || leaf.ExtKeyUsage[0] != x509.ExtKeyUsageServerAuth {
		t.Fatal("incorrect server identity")
	}
	for _, c := range []*x509.Certificate{root, leaf} {
		if c.SignatureAlgorithm != x509.ECDSAWithSHA256 || c.NotAfter.Sub(c.NotBefore) != 180*24*time.Hour {
			t.Fatal("incorrect signature or lifetime")
		}
	}
	hash := sha256.Sum256(id.Certificate)
	if len(id.Fingerprint()) != 95 || strings.ReplaceAll(id.Fingerprint(), ":", "") != fmt.Sprintf("%X", hash) {
		t.Fatal("incorrect public certificate fingerprint")
	}
	encoded, err := json.Marshal(id)
	if err != nil || bytes.Contains(encoded, []byte(`"Key"`)) || fmt.Sprintf("%#v", id) != id.Fingerprint() || fmt.Sprint(id) != id.Fingerprint() {
		t.Fatal("TLS key may appear in output")
	}

	parsed, err := x509.ParsePKCS8PrivateKey(id.Key)
	if err != nil {
		t.Fatal(err)
	}
	server, ok := parsed.(*ecdsa.PrivateKey)
	if !ok || server.PublicKey.Equal(root.PublicKey) || !server.PublicKey.Equal(leaf.PublicKey) {
		t.Fatal("incorrect key in TLS identity")
	}
	roots := x509.NewCertPool()
	roots.AddCert(root)
	if _, err := leaf.Verify(x509.VerifyOptions{Roots: roots, KeyUsages: []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth}}); err == nil {
		t.Fatal("trusted server identity for client authentication")
	}

	// Use an in-memory channel and the generated root only.
	a, b := net.Pipe()
	defer a.Close()
	defer b.Close()
	listener := tls.Server(a, &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{{Certificate: [][]byte{id.Leaf}, PrivateKey: server}}})
	phone := tls.Client(b, &tls.Config{MinVersion: tls.VersionTLS13, ServerName: ip.String(), RootCAs: roots})
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- listener.HandshakeContext(ctx) }()
	if err := phone.HandshakeContext(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

type memoryKeys struct {
	data              []byte
	readErr, writeErr error
	reads, writes     int
}

func (m *memoryKeys) read() ([]byte, error) {
	m.reads++
	return bytes.Clone(m.data), m.readErr
}

func (m *memoryKeys) write(raw []byte, replace bool) error {
	if m.writeErr != nil {
		return m.writeErr
	}
	if (m.data != nil) != replace {
		return errors.New("expected a single active item")
	}
	m.writes++
	m.data = bytes.Clone(raw)
	return nil
}

func TestLoadRejectsInvalidAddressesBeforeStorage(t *testing.T) {
	keys := &memoryKeys{}
	store := identityStore{keys: keys, now: time.Now}
	for _, addr := range []string{"", "127.0.0.1", "0.0.0.0", "169.254.1.2", "203.0.113.7", "fc00::1", "::1"} {
		ip := net.ParseIP(addr)
		if _, err := New(ip); err == nil {
			t.Errorf("generated a certificate for %q", addr)
		}
		if _, err := store.load(ip); err == nil {
			t.Errorf("loaded a certificate for %q", addr)
		}
	}
	if keys.reads != 0 || keys.writes != 0 {
		t.Fatal("invalid address accessed storage")
	}
}

func TestStoreKeepsOneIdentityAndRotates(t *testing.T) {
	ip := net.ParseIP("10.1.2.3")
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	keys := &memoryKeys{}
	store := identityStore{keys: keys, now: func() time.Time { return now }}
	load := func(ip net.IP) Identity {
		t.Helper()
		id, err := store.load(ip)
		if err != nil || !id.valid(ip, now) {
			t.Fatalf("invalid load: %v", err)
		}
		return id
	}
	original := load(ip)
	now = now.Add(172 * 24 * time.Hour)
	reused := load(ip.To4())
	if !bytes.Equal(original.Key, reused.Key) || !bytes.Equal(original.Leaf, reused.Leaf) || original.Fingerprint() != reused.Fingerprint() || keys.writes != 1 {
		t.Fatal("same address did not retain the original identity")
	}
	now = now.Add(24 * time.Hour)
	renewed := load(ip)
	if renewed.Fingerprint() == original.Fingerprint() || bytes.Equal(renewed.Key, original.Key) || keys.writes != 2 {
		t.Fatal("did not renew before expiry")
	}
	moved := load(net.ParseIP("172.16.1.2"))
	if moved.Fingerprint() == renewed.Fingerprint() || keys.writes != 3 {
		t.Fatal("address change did not rotate the root")
	}
	again := load(ip)
	if again.Fingerprint() == renewed.Fingerprint() || keys.writes != 4 {
		t.Fatal("recovered an inactive identity")
	}
}

func TestStoreRejectsDamagedIdentitiesAndKeychainFailures(t *testing.T) {
	ip := net.ParseIP("192.168.0.9")
	id, err := New(ip)
	if err != nil {
		t.Fatal(err)
	}
	other, err := New(ip)
	if err != nil {
		t.Fatal(err)
	}
	keys := &memoryKeys{}
	store := identityStore{keys: keys, now: time.Now}
	for _, bad := range []Identity{
		{Certificate: id.Certificate, Leaf: id.Leaf, Key: other.Key},
		{Certificate: other.Certificate, Leaf: id.Leaf, Key: id.Key},
		{Certificate: id.Certificate, Leaf: []byte("broken"), Key: id.Key},
	} {
		keys.data, err = asn1.Marshal(bad)
		if err != nil {
			t.Fatal(err)
		}
		got, err := store.load(ip)
		if err != nil || !got.valid(ip, time.Now()) || got.Fingerprint() == bad.Fingerprint() {
			t.Fatal("retained damaged material")
		}
	}
	const secret = "synthetic sensitive detail"
	for _, failure := range []*memoryKeys{
		{readErr: errors.New(secret)},
		{writeErr: errors.New(secret)},
		{data: []byte("invalid record"), writeErr: errors.New(secret)},
	} {
		store.keys = failure
		got, err := store.load(ip)
		if err == nil || strings.Contains(err.Error(), secret) || len(got.Key) != 0 || failure.writes != 0 {
			t.Fatal("storage failure exposed key material or allowed startup")
		}
	}
}

func TestConcurrentStartupSharesAnIdentity(t *testing.T) {
	keys := &memoryKeys{}
	store := identityStore{keys: keys, now: time.Now}
	var wg sync.WaitGroup
	fingerprints := make([]string, 12)
	for i := range fingerprints {
		wg.Go(func() {
			id, err := store.load(net.ParseIP("10.20.30.40"))
			if err != nil {
				t.Error(err)
				return
			}
			fingerprints[i] = id.Fingerprint()
		})
	}
	wg.Wait()
	if keys.writes != 1 {
		t.Fatal("multiple concurrent writes")
	}
	for _, f := range fingerprints {
		if f == "" || f != fingerprints[0] {
			t.Fatal("concurrent calls received different identities")
		}
	}
}
