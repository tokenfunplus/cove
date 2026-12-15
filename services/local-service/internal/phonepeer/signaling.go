// Package phonepeer runs only the one-shot WebRTC transport. It never receives
// a desktop credential, database handle or desktop HTTP handler.
package phonepeer

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

var errPair = errors.New("phone connection unavailable")

func ValidOrigin(origin string) bool {
	u, err := url.Parse(origin)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && origin == "https://"+u.Host
}

type invitation struct {
	origin, owner string
	room, secret  []byte
	client        *http.Client
	local         *localRoom
}

func newInvitation(origin string) *invitation {
	room, key, owner := make([]byte, 32), make([]byte, 32), make([]byte, 32)
	rand.Read(room)
	rand.Read(key)
	rand.Read(owner)
	return &invitation{origin: origin, room: room, secret: key, owner: hex.EncodeToString(owner), client: &http.Client{
		Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

func (i *invitation) box(role string) (cipher.AEAD, error) {
	key, err := hkdf.Key(sha256.New, i.secret, i.room, "cove-phone-v1/"+role, 32)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCMWithRandomNonce(block)
}

func (i *invitation) post(ctx context.Context, path string, data []byte) ([]byte, int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, i.origin+"/phone/"+path, bytes.NewReader(data))
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("Cove-Room", hex.EncodeToString(i.room))
	req.Header.Set("Cove-Owner", i.owner)
	req.Header.Set("Content-Type", "application/octet-stream")
	resp, err := i.client.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	out, err := io.ReadAll(io.LimitReader(resp.Body, 16385))
	if len(out) > 16384 {
		return nil, 0, errPair
	}
	return out, resp.StatusCode, err
}

func (i *invitation) exchange(ctx context.Context, offer string, ready func(string) error) (string, error) {
	var pin string
	for line := range strings.SplitSeq(offer, "\r\n") {
		if value, ok := strings.CutPrefix(line, "a=fingerprint:sha-256 "); ok {
			pin = strings.ToLower(strings.ReplaceAll(value, ":", ""))
		}
	}
	if len(pin) != 64 {
		return "", errPair
	}
	enc, err := i.box("offer")
	if err != nil {
		return "", err
	}
	dec, err := i.box("answer")
	if err != nil {
		return "", err
	}
	sealed := enc.Seal(nil, nil, []byte(offer), nil)
	link := i.origin + "/phone/index.html#1." + hex.EncodeToString(i.room) + "." + hex.EncodeToString(i.secret) + "." + pin
	var data []byte
	if i.local != nil {
		data, err = i.local.exchange(ctx, sealed, link, ready)
	} else {
		data, err = i.hostedExchange(ctx, sealed, link, ready)
	}
	if err != nil || len(data) < dec.Overhead() {
		return "", errPair
	}
	answer, err := dec.Open(nil, nil, data, nil)
	if err != nil {
		return "", errPair
	}
	return string(answer), nil
}

func (i *invitation) hostedExchange(ctx context.Context, sealed []byte, link string, ready func(string) error) ([]byte, error) {
	if _, code, err := i.post(ctx, "offer", sealed); err != nil || code != 201 {
		return nil, errPair
	}
	if err := ready(link); err != nil {
		return nil, err
	}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-ticker.C:
			data, code, err := i.post(ctx, "poll", nil)
			if err != nil || code == 204 {
				continue
			}
			if code != 200 {
				return nil, errPair
			}
			return data, nil
		}
	}
}
