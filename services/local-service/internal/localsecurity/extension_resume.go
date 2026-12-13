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
	// Clear invalidates an existing grant before removing the file. If removal
	// fails, only the supplied cleanup record may survive.
	Clear(revoked []byte) error
}

type savedGrant struct {
	Port         int
	Digest       []byte
	Deadline     time.Time
	Revoked      bool   `json:",omitempty"`
	Conversation string `json:",omitempty"`
	Threads      map[string]bool
}

// The launcher supplies the port of the bound IPv4 loopback listener, which
// may differ from the preferred port. Never infer it from request headers.
func (access *ExtensionAccess) WithStorage(store GrantStorage, port int) *ExtensionAccess {
	if store == nil || port < 1 || port > 65535 {
		return access
	}
	access.store, access.port = store, port
	data, err := store.Load()
	if err != nil {
		return access
	}
	var saved savedGrant
	now := access.clock()
	if json.Unmarshal(data, &saved) != nil || saved.Port != port || len(saved.Digest) != sha256.Size ||
		!now.Before(saved.Deadline) || saved.Deadline.After(now.Add(extensionGrantTTL)) ||
		(!saved.Revoked && (saved.Conversation == "" || saved.Threads == nil || len(saved.Threads) > 128)) {
		_ = store.Clear(nil)
		return access
	}
	if saved.Revoked {
		access.cleanup = &saved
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
	data, err := json.Marshal(savedGrant{
		Port: access.port, Digest: access.digest, Conversation: access.grant.ConversationID,
		Deadline: access.grant.ExpiresAt, Threads: access.threads,
	})
	if err != nil {
		return err
	}
	return access.store.Save(data)
}

func (access *ExtensionAccess) clearStorage() error {
	if access.store == nil {
		return nil
	}
	var revoked []byte
	if access.cleanup != nil {
		var err error
		revoked, err = json.Marshal(access.cleanup)
		if err != nil {
			return err
		}
	}
	if err := access.store.Clear(revoked); err != nil {
		return err
	}
	access.cleanup = nil
	return nil
}

// Chrome verifies the endpoint before every authenticated request, including
// a retry of DELETE /connection. A cleanup verifier never passes Authorize.
func (access *ExtensionAccess) Proof(nonce []byte) []byte {
	access.mu.Lock()
	defer access.mu.Unlock()
	if len(nonce) != 32 {
		return nil
	}
	digest, deadline := access.digest, access.grant.ExpiresAt
	if pending := access.cleanup; pending != nil {
		digest, deadline = pending.Digest, pending.Deadline
	} else if !access.remember {
		return nil
	}
	if !access.clock().Before(deadline) {
		return nil
	}
	mac := hmac.New(sha256.New, digest)
	mac.Write(nonce)
	return mac.Sum(nil)
}
