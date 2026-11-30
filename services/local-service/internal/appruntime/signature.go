package appruntime

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
)

const signatureFile = "signature.json"

type packageSignature struct {
	PublicKey string `json:"publicKey"`
	Signature string `json:"signature"`
}

// The signature covers every package byte except the detached signature itself.
// A self-supplied key proves update continuity, not the publisher's real identity.
func (pkg *Package) signingMessage() []byte {
	files := make(map[string][]byte, len(pkg.Files))
	for name, raw := range pkg.Files {
		if name != signatureFile {
			files[name] = raw
		}
	}
	return []byte("cove.browser-app.signature/1\n" + (&Package{Files: files}).Digest())
}
func (pkg *Package) verifySignature() error {
	pkg.PublisherKey = ""
	raw, ok := pkg.Files[signatureFile]
	if !ok {
		return nil
	}
	var signature packageSignature
	if len(raw) > 1024 || decodeStrict(raw, &signature) != nil {
		return errors.New("invalid app signature document")
	}
	key, err := base64.StdEncoding.DecodeString(signature.PublicKey)
	if err != nil || len(key) != ed25519.PublicKeySize {
		return errors.New("invalid app signing public key")
	}
	proof, err := base64.StdEncoding.DecodeString(signature.Signature)
	if err != nil || !ed25519.Verify(key, pkg.signingMessage(), proof) {
		return errors.New("app signature does not match package contents")
	}
	pkg.PublisherKey = base64.StdEncoding.EncodeToString(key)
	return nil
}
func (pkg *Package) Sign(seed []byte) error {
	if len(seed) != ed25519.SeedSize {
		return errors.New("signing key must contain a 32-byte Ed25519 seed")
	}
	key := ed25519.NewKeyFromSeed(seed)
	signature := packageSignature{base64.StdEncoding.EncodeToString(key.Public().(ed25519.PublicKey)), base64.StdEncoding.EncodeToString(ed25519.Sign(key, pkg.signingMessage()))}
	raw, err := json.Marshal(signature)
	if err != nil {
		return err
	}
	pkg.Files[signatureFile] = raw
	return pkg.verifySignature()
}
