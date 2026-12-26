package localsecurity

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"sync"
	"time"
)

const (
	ExtensionPairingTTL  = 5 * time.Minute
	extensionGrantTTL    = 12 * time.Hour
	extensionAppViewTTL  = 30 * time.Minute
	maxExtensionAppViews = 8
)

var ErrInvalidExtensionCode = errors.New("invalid extension pairing code")
var ErrExtensionGrantExpired = errors.New("extension grant is no longer active")

type ExtensionGrant struct {
	ConversationID string
	ExpiresAt      time.Time
	Context        context.Context
}

type ExtensionAppView struct {
	CopyID     string
	Generation uint64
	Revision   uint64
	Context    context.Context
	cancel     context.CancelFunc
	expiresAt  time.Time
}

type ExtensionAccess struct {
	mu          sync.Mutex
	clock       Clock
	code        string
	codeExpires time.Time
	digest      []byte
	store       GrantStorage
	port        int
	cleanup     *savedGrant
	remember    bool
	grant       ExtensionGrant
	cancel      context.CancelFunc
	appViews    map[string]ExtensionAppView
	threads     map[string]bool
	handoffs    map[string]*pendingExtensionHandoff
}

func NewExtensionAccess(clock Clock) *ExtensionAccess {
	if clock == nil {
		clock = time.Now
	}
	return &ExtensionAccess{clock: clock}
}

func (access *ExtensionAccess) IssueCode() (string, error) {
	code, err := secureToken()
	if err != nil {
		return "", err
	}
	access.mu.Lock()
	defer access.mu.Unlock()
	access.code = code
	access.codeExpires = access.clock().Add(ExtensionPairingTTL)
	return code, nil
}

func (access *ExtensionAccess) Redeem(code string, createScope func() (string, error)) (string, error) {
	return access.Pair(code, false, createScope)
}

func (access *ExtensionAccess) Pair(code string, remember bool, createScope func() (string, error)) (string, error) {
	access.mu.Lock()
	defer access.mu.Unlock()
	if access.code == "" || !access.clock().Before(access.codeExpires) ||
		subtle.ConstantTimeCompare([]byte(code), []byte(access.code)) != 1 {
		return "", ErrInvalidExtensionCode
	}
	token, err := secureToken()
	if err != nil {
		return "", err
	}
	conversationID, err := createScope()
	if err != nil {
		return "", err
	}
	if err := access.revoke(); err != nil {
		return "", err
	}
	ctx, cancel := context.WithCancel(context.Background())
	digest := sha256.Sum256([]byte(token))
	access.digest = digest[:]
	access.remember = remember && access.store != nil
	access.grant = ExtensionGrant{ConversationID: conversationID, ExpiresAt: access.clock().Add(extensionGrantTTL), Context: ctx}
	access.cancel = cancel
	access.appViews = make(map[string]ExtensionAppView)
	access.threads = make(map[string]bool)
	if err := access.persist(); err != nil {
		_ = access.revoke()
		return "", err
	}
	return token, nil
}

func (access *ExtensionAccess) Authorize(token string) (ExtensionGrant, bool) {
	access.mu.Lock()
	defer access.mu.Unlock()
	if !access.matches(token, access.digest, access.grant.ExpiresAt) {
		return ExtensionGrant{}, false
	}
	return access.grant, true
}

// NewThread only admits conversations created by this grant, never desktop IDs.
func (access *ExtensionAccess) NewThread(grant ExtensionGrant, create func() (string, error)) (string, error) {
	access.mu.Lock()
	defer access.mu.Unlock()
	if !access.currentGrant(grant, access.clock()) || len(access.threads) >= 128 {
		return "", ErrExtensionGrantExpired
	}
	id, err := create()
	if err == nil {
		access.threads[id] = true
		if err = access.persist(); err != nil {
			delete(access.threads, id)
		}
	}
	return id, err
}

func (access *ExtensionAccess) OwnsThread(grant ExtensionGrant, id string) bool {
	access.mu.Lock()
	defer access.mu.Unlock()
	return access.currentGrant(grant, access.clock()) && access.threads[id]
}

func (access *ExtensionAccess) matches(token string, verifier []byte, deadline time.Time) bool {
	digest := sha256.Sum256([]byte(token))
	return access.clock().Before(deadline) && subtle.ConstantTimeCompare(digest[:], verifier) == 1
}

// Disconnect checks the credential and revokes under one lock. A failed
// cleanup cannot authorize any other operation or cancel a later pairing.
func (access *ExtensionAccess) Disconnect(token string) error {
	access.mu.Lock()
	defer access.mu.Unlock()
	if pending := access.cleanup; pending != nil && access.matches(token, pending.Digest, pending.Deadline) {
		return access.clearStorage()
	}
	if !access.matches(token, access.digest, access.grant.ExpiresAt) {
		return ErrExtensionGrantExpired
	}
	return access.revoke()
}

// Revoke is called from the authenticated desktop settings.
func (access *ExtensionAccess) Revoke() error {
	access.mu.Lock()
	defer access.mu.Unlock()
	return access.revoke()
}

func (access *ExtensionAccess) OpenApp(grant ExtensionGrant, view ExtensionAppView) (string, error) {
	token, err := secureToken()
	if err != nil {
		return "", err
	}
	access.mu.Lock()
	defer access.mu.Unlock()
	now := access.clock()
	if !access.currentGrant(grant, now) {
		return "", ErrExtensionGrantExpired
	}
	var oldestToken string
	var oldest time.Time
	for key, existing := range access.appViews {
		if !now.Before(existing.expiresAt) {
			access.closeApp(key)
		} else if oldest.IsZero() || existing.expiresAt.Before(oldest) {
			oldestToken, oldest = key, existing.expiresAt
		}
	}
	if len(access.appViews) >= maxExtensionAppViews {
		access.closeApp(oldestToken)
	}
	view.expiresAt = now.Add(extensionAppViewTTL)
	view.Context, view.cancel = context.WithCancel(access.grant.Context)
	access.appViews[token] = view
	return token, nil
}

func (access *ExtensionAccess) AppView(grant ExtensionGrant, token, copyID string) (ExtensionAppView, bool) {
	access.mu.Lock()
	defer access.mu.Unlock()
	now := access.clock()
	view, ok := access.appViews[token]
	if !ok || !access.currentGrant(grant, now) || view.CopyID != copyID {
		return ExtensionAppView{}, false
	}
	if !now.Before(view.expiresAt) {
		access.closeApp(token)
		return ExtensionAppView{}, false
	}
	view.expiresAt = now.Add(extensionAppViewTTL)
	access.appViews[token] = view
	return view, true
}

func (access *ExtensionAccess) CloseApp(grant ExtensionGrant, token, copyID string) {
	access.mu.Lock()
	defer access.mu.Unlock()
	if view, ok := access.appViews[token]; ok && view.CopyID == copyID && access.currentGrant(grant, access.clock()) {
		access.closeApp(token)
	}
}

func (access *ExtensionAccess) closeApp(token string) {
	access.appViews[token].cancel()
	delete(access.appViews, token)
}

func (access *ExtensionAccess) currentGrant(grant ExtensionGrant, now time.Time) bool {
	return grant.Context != nil && grant.Context == access.grant.Context && now.Before(access.grant.ExpiresAt)
}

func (access *ExtensionAccess) revoke() error {
	if access.cancel != nil {
		access.cancel()
	}
	if access.remember {
		access.cleanup = &savedGrant{Port: access.port, Digest: access.digest, Deadline: access.grant.ExpiresAt, Revoked: true}
	}
	access.code = ""
	access.digest = nil
	access.remember = false
	access.grant = ExtensionGrant{}
	access.cancel = nil
	access.appViews = nil
	access.threads = nil
	for _, pending := range access.handoffs {
		pending.timer.Stop()
	}
	access.handoffs = nil
	return access.clearStorage()
}
