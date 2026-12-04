package appruntime

import (
	"context"
	"crypto/rand"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestSignedPackageIntegrityAndUpdateContinuity(t *testing.T) {
	key := make([]byte, 32)
	rand.Read(key)
	other := make([]byte, 32)
	rand.Read(other)
	first := fixturePackage(t, "1.0.0")
	if err := first.Sign(key); err != nil {
		t.Fatal(err)
	}
	raw, err := first.Archive()
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := ReadArchive(raw)
	if err != nil || decoded.PublisherKey == "" {
		t.Fatal("signed roundtrip", err)
	}
	decoded.Files["index.html"] = []byte("tampered")
	if _, err = FromFiles(decoded.Files); err == nil {
		t.Fatal("tampered resource accepted")
	}
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := New(store, nil, nil, nil)
	ctx := context.Background()
	preview, err := service.Preview("owner", first)
	if err != nil {
		t.Fatal(err)
	}
	installed, err := service.Install(ctx, "owner", preview.ID, "", "Signed", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, seed := range [][]byte{nil, other} {
		next := fixturePackage(t, "1.1.0")
		if seed != nil {
			if err = next.Sign(seed); err != nil {
				t.Fatal(err)
			}
		}
		preview, err = service.Preview("owner", next)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = service.Install(ctx, "owner", preview.ID, installed.ID, "", nil, nil); err == nil {
			t.Fatal("unauthenticated replacement accepted")
		}
	}
	next := fixturePackage(t, "1.1.0")
	if err = next.Sign(key); err != nil {
		t.Fatal(err)
	}
	preview, err = service.Preview("owner", next)
	if err != nil {
		t.Fatal(err)
	}
	updated, err := service.Install(ctx, "owner", preview.ID, installed.ID, "", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if updated.PublisherKey != installed.PublisherKey {
		t.Fatal("signer changed")
	}
}
func TestInvalidPackageSignatureFailsClosed(t *testing.T) {
	pkg := fixturePackage(t, "1.0.0")
	pkg.Files[signatureFile] = []byte(`{"publicKey":"bad","signature":"bad"}`)
	if _, err := FromFiles(pkg.Files); err == nil {
		t.Fatal("invalid signature accepted")
	}
}
