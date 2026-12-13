package localsecurity

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/json"
	"time"
)

type GrantStorage interface {
	Load() ([]byte, error)
	Save([]byte) error
}

type savedGrant struct {
	Digest       []byte
	Conversation string
	Deadline     time.Time
	Threads      map[string]bool
}

func (access *ExtensionAccess) WithStorage(store GrantStorage) *ExtensionAccess {
	access.store = store
	if store == nil {
		return access
	}
	data, err := store.Load()
	if err != nil {
		return access
	}
	var saved savedGrant
	now := access.clock()
	if json.Unmarshal(data, &saved) != nil || len(saved.Digest) != sha256.Size || saved.Conversation == "" ||
		!now.Before(saved.Deadline) || saved.Deadline.After(now.Add(extensionGrantTTL)) || saved.Threads == nil || len(saved.Threads) > 128 {
		_ = store.Save(nil)
		return access
	}
	ctx, cancel := context.WithCancel(context.Background())
	access.grant = ExtensionGrant{ConversationID: saved.Conversation, ExpiresAt: saved.Deadline, Context: ctx}
	access.cancel = cancel
	access.digest = saved.Digest
	access.threads = saved.Threads
	access.appViews = make(map[string]ExtensionAppView)
	access.remember = true
	return access
}

func (access *ExtensionAccess) persist() error {
	if !access.remember || access.store == nil {
		return nil
	}
	data, err := json.Marshal(savedGrant{access.digest, access.grant.ConversationID, access.grant.ExpiresAt, access.threads})
	if err != nil {
		return err
	}
	return access.store.Save(data)
}

// Proof lets a returning browser verify the same loopback service before
// presenting its remembered credential. It is bound to a fresh browser nonce.
func (access *ExtensionAccess) Proof(nonce []byte) []byte {
	access.mu.Lock()
	defer access.mu.Unlock()
	if len(nonce) != 32 || !access.remember || !access.clock().Before(access.grant.ExpiresAt) {
		return nil
	}
	mac := hmac.New(sha256.New, access.digest)
	mac.Write(nonce)
	return mac.Sum(nil)
}
