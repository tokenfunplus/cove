// Package phoneidentity issues a single-address HTTPS identity for Cove's
// phone listener. Only the public issuer certificate is shared for trust.
package phoneidentity

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"errors"
	"fmt"
	"net"
	"strings"
	"time"
)

const (
	lifetime    = 180 * 24 * time.Hour
	renewBefore = 7 * 24 * time.Hour
)

var errAddress = errors.New("phone HTTPS requires a private Wi-Fi IPv4 address")

// Identity contains the DER issuer certificate, TLS leaf and PKCS#8 TLS key.
// The private key stays on the Mac and is excluded from ordinary JSON output.
type Identity struct {
	Certificate []byte
	Leaf        []byte
	Key         []byte `json:"-"`
}

// Fingerprint is the SHA-256 fingerprint of the public certificate to trust.
func (id Identity) Fingerprint() string {
	return strings.ReplaceAll(fmt.Sprintf("% X", sha256.Sum256(id.Certificate)), " ", ":")
}

// Avoid exposing key material in diagnostics, including %#v.
func (id Identity) String() string   { return id.Fingerprint() }
func (id Identity) GoString() string { return id.Fingerprint() }

// New creates an ephemeral identity without accessing Keychain.
func New(ip net.IP) (Identity, error) {
	return generate(ip.To4(), time.Now())
}

func generate(ip net.IP, now time.Time) (Identity, error) {
	if len(ip) != net.IPv4len || !ip.IsPrivate() {
		return Identity{}, errAddress
	}
	server, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return Identity{}, err
	}
	ca, leaf, err := issue(ip, now, &server.PublicKey)
	if err != nil {
		return Identity{}, err
	}
	key, err := x509.MarshalPKCS8PrivateKey(server)
	if err != nil {
		return Identity{}, err
	}
	id := Identity{Certificate: ca, Leaf: leaf, Key: key}
	if !id.valid(ip, now) {
		clear(key)
		return Identity{}, errors.New("could not verify the new phone HTTPS certificate")
	}
	return id, nil
}

// The signing key is scoped to this call. It is never serialized, retained in
// Identity or made available to the TLS listener. Renewal creates a new root.
func issue(ip net.IP, now time.Time, server *ecdsa.PublicKey) ([]byte, []byte, error) {
	signer, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, nil, err
	}
	start := now.UTC().Truncate(time.Second).Add(-5 * time.Minute)
	root := &x509.Certificate{
		Subject:            pkix.Name{CommonName: "Cove Phone Access " + ip.String()},
		SignatureAlgorithm: x509.ECDSAWithSHA256,
		NotBefore:          start, NotAfter: start.Add(lifetime),
		BasicConstraintsValid: true, IsCA: true, MaxPathLenZero: true,
		KeyUsage:                    x509.KeyUsageCertSign,
		ExtKeyUsage:                 []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		PermittedDNSDomainsCritical: true,
		PermittedIPRanges:           []*net.IPNet{{IP: ip, Mask: net.CIDRMask(32, 32)}},
	}
	ca, err := x509.CreateCertificate(rand.Reader, root, root, &signer.PublicKey, signer)
	if err != nil {
		return nil, nil, err
	}
	// Use the generated subject key identifier as the leaf's authority ID.
	issuer, err := x509.ParseCertificate(ca)
	if err != nil {
		return nil, nil, err
	}
	leaf := &x509.Certificate{
		Subject:            pkix.Name{CommonName: ip.String()},
		SignatureAlgorithm: x509.ECDSAWithSHA256,
		NotBefore:          start, NotAfter: root.NotAfter,
		BasicConstraintsValid: true,
		KeyUsage:              x509.KeyUsageDigitalSignature,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		IPAddresses:           []net.IP{ip},
	}
	der, err := x509.CreateCertificate(rand.Reader, leaf, issuer, server, signer)
	return ca, der, err
}

func validCertificate(c *x509.Certificate, now time.Time) bool {
	pub, ok := c.PublicKey.(*ecdsa.PublicKey)
	return ok && pub.Curve == elliptic.P256() && c.SignatureAlgorithm == x509.ECDSAWithSHA256 &&
		c.BasicConstraintsValid && len(c.UnhandledCriticalExtensions) == 0 &&
		len(c.ExtKeyUsage) == 1 && c.ExtKeyUsage[0] == x509.ExtKeyUsageServerAuth && len(c.UnknownExtKeyUsage) == 0 &&
		!now.Before(c.NotBefore) && c.NotAfter.After(now.Add(renewBefore)) && c.NotAfter.Sub(c.NotBefore) <= lifetime
}

func (id Identity) valid(ip net.IP, now time.Time) bool {
	root, err := x509.ParseCertificate(id.Certificate)
	if err != nil || !validCertificate(root, now) || !root.IsCA || !root.MaxPathLenZero ||
		root.KeyUsage != x509.KeyUsageCertSign || !bytes.Equal(root.RawSubject, root.RawIssuer) ||
		root.CheckSignatureFrom(root) != nil || !root.PermittedDNSDomainsCritical || len(root.PermittedIPRanges) != 1 {
		return false
	}
	permitted := root.PermittedIPRanges[0]
	ones, bits := permitted.Mask.Size()
	if ones != 32 || bits != 32 || !ip.Equal(permitted.IP) {
		return false
	}
	leaf, err := x509.ParseCertificate(id.Leaf)
	if err != nil || !validCertificate(leaf, now) || leaf.IsCA || leaf.KeyUsage != x509.KeyUsageDigitalSignature ||
		len(leaf.IPAddresses) != 1 || !ip.Equal(leaf.IPAddresses[0]) || len(leaf.DNSNames)+len(leaf.URIs)+len(leaf.EmailAddresses) != 0 ||
		leaf.NotAfter.After(root.NotAfter) || leaf.NotBefore.Before(root.NotBefore) {
		return false
	}
	k, err := x509.ParsePKCS8PrivateKey(id.Key)
	server, ok := k.(*ecdsa.PrivateKey)
	if err != nil || !ok || !server.PublicKey.Equal(leaf.PublicKey) || server.PublicKey.Equal(root.PublicKey) {
		return false
	}
	roots := x509.NewCertPool()
	roots.AddCert(root)
	_, err = leaf.Verify(x509.VerifyOptions{Roots: roots, CurrentTime: now, DNSName: ip.String(), KeyUsages: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}})
	return err == nil
}
