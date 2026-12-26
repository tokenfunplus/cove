package localsecurity

import (
	"time"

	"github.com/google/uuid"
)

const (
	extensionHandoffTTL  = 2 * time.Minute
	maxExtensionHandoffs = 8
)

// ExtensionHandoff is presentation-only. It never grants read access to Chat.
type ExtensionHandoff struct {
	Kind           string
	ConversationID string
	Text           string
}

type pendingExtensionHandoff struct {
	ExtensionHandoff
	expiresAt time.Time
	timer     *time.Timer
	sessionID string
}

// StageHandoff keeps the reviewed content entirely in memory. The opaque ID
// can only be redeemed alongside a fresh, independent Launcher credential.
func (access *ExtensionAccess) StageHandoff(grant ExtensionGrant, value ExtensionHandoff) (string, bool) {
	access.mu.Lock()
	defer access.mu.Unlock()
	now := access.clock()
	if !access.currentGrant(grant, now) || value.ConversationID != grant.ConversationID ||
		(value.ConversationID != access.grant.ConversationID && !access.threads[value.ConversationID]) {
		return "", false
	}
	if access.handoffs == nil {
		access.handoffs = make(map[string]*pendingExtensionHandoff)
	}
	if len(access.handoffs) >= maxExtensionHandoffs {
		var oldest string
		for id, pending := range access.handoffs {
			if oldest == "" || pending.expiresAt.Before(access.handoffs[oldest].expiresAt) {
				oldest = id
			}
		}
		access.handoffs[oldest].timer.Stop()
		delete(access.handoffs, oldest)
	}
	id := uuid.NewString()
	ttl := min(extensionHandoffTTL, access.grant.ExpiresAt.Sub(now))
	timer := time.AfterFunc(ttl, func() {
		access.mu.Lock()
		defer access.mu.Unlock()
		delete(access.handoffs, id)
	})
	access.handoffs[id] = &pendingExtensionHandoff{ExtensionHandoff: value, expiresAt: now.Add(ttl), timer: timer}
	return id, true
}

// OpenHandoff consumes the link once. A task's text can only be retrieved
// separately by the Browser Session established by this launch.
func (access *ExtensionAccess) OpenHandoff(id, sessionID string) (kind, conversationID string, ok bool) {
	access.mu.Lock()
	defer access.mu.Unlock()
	pending := access.handoffs[id]
	if pending == nil || pending.sessionID != "" || sessionID == "" || !access.clock().Before(pending.expiresAt) {
		return "", "", false
	}
	if pending.Kind == "task" {
		pending.sessionID = sessionID
	} else {
		pending.timer.Stop()
		delete(access.handoffs, id)
	}
	return pending.Kind, pending.ConversationID, true
}

func (access *ExtensionAccess) ClaimTask(sessionID string) (ExtensionHandoff, bool) {
	access.mu.Lock()
	defer access.mu.Unlock()
	for id, pending := range access.handoffs {
		if sessionID != "" && pending.sessionID == sessionID && access.clock().Before(pending.expiresAt) {
			pending.timer.Stop()
			delete(access.handoffs, id)
			return pending.ExtensionHandoff, true
		}
	}
	return ExtensionHandoff{}, false
}
