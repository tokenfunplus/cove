package phoneidentity

import (
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

// Exercise the platform's TLS server policy with explicit temporary public
// anchors. The test never searches or changes the user's trust settings.
func TestLocalCertificateWithAppleTLSVerifier(t *testing.T) {
	const address = "192.168.42.1"
	id, err := New(net.ParseIP(address))
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	leaf, root := filepath.Join(dir, "leaf.cer"), filepath.Join(dir, "issuer.cer")
	for path, data := range map[string][]byte{leaf: id.Leaf, root: id.Certificate} {
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	verify := func(ip string) error {
		return exec.CommandContext(t.Context(), "/usr/bin/security", "verify-cert", "-N", "-L", "-p", "ssl", "-n", ip, "-c", leaf, "-r", root).Run()
	}
	if err := verify(address); err != nil {
		t.Fatal("Apple TLS verification failed", err)
	}
	if verify("192.168.42.2") == nil {
		t.Fatal("accepted an unrelated address")
	}
}
