package localsecurity

import (
	"context"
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
	token       string
	grant       ExtensionGrant
	cancel      context.CancelFunc
	appViews    map[string]ExtensionAppView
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
	access.revoke()
	ctx, cancel := context.WithCancel(context.Background())
	access.token = token
	access.grant = ExtensionGrant{ConversationID: conversationID, ExpiresAt: access.clock().Add(extensionGrantTTL), Context: ctx}
	access.cancel = cancel
	access.appViews = make(map[string]ExtensionAppView)
	return token, nil
}

func (access *ExtensionAccess) Authorize(token string) (ExtensionGrant, bool) {
	access.mu.Lock()
	defer access.mu.Unlock()
	if access.token == "" || !access.clock().Before(access.grant.ExpiresAt) ||
		subtle.ConstantTimeCompare([]byte(token), []byte(access.token)) != 1 {
		return ExtensionGrant{}, false
	}
	return access.grant, true
}

func (access *ExtensionAccess) Revoke(conversationID string) {
	access.mu.Lock()
	defer access.mu.Unlock()
	if conversationID == "" || access.grant.ConversationID == conversationID {
		access.revoke()
	}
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

func (access *ExtensionAccess) revoke() {
	if access.cancel != nil {
		access.cancel()
	}
	access.code = ""
	access.token = ""
	access.grant = ExtensionGrant{}
	access.cancel = nil
	access.appViews = nil
}
