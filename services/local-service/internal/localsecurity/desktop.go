package localsecurity

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"slices"
	"sync"
	"time"

	"github.com/google/uuid"
)

const (
	DesktopPairingTTL      = 5 * time.Minute
	desktopConfirmationTTL = 30 * time.Second
	desktopGrantTTL        = 12 * time.Hour
	maxDesktopConnections  = 8
)

var ErrDesktopLimit = errors.New("desktop connection limit reached")

// DesktopConnection contains only the details visible to the approving user.
// A label identifies a grant for revocation. It does not verify a binary.
type DesktopConnection struct {
	Capabilities         []string  `json:"capabilities,omitempty"`
	ID                   string    `json:"id"`
	Label                string    `json:"label"`
	Pending              bool      `json:"pending"`
	AwaitingConfirmation bool      `json:"awaiting_confirmation,omitempty"`
	ExpiresAt            time.Time `json:"expires_at"`
}

type desktopEntry struct {
	DesktopConnection
	digest   [sha256.Size]byte
	redeemed bool // the digest now identifies a bearer, even while confirmation is pending
	ctx      context.Context
	cancel   context.CancelFunc
	slot     *desktopSlot
}

type DesktopGrant struct {
	Capabilities []string
	ID           string
	Context      context.Context
	slot         *desktopSlot
	clock        Clock
	expiresAt    time.Time
	cancel       context.CancelFunc
}

// Err checks the displayed deadline before admitting work or sending output.
// On macOS a monotonic timer can pause while the machine sleeps.
func (g DesktopGrant) Err() error {
	if g.clock != nil && !g.clock().Before(g.expiresAt) {
		g.cancel()
	}
	return g.Context.Err()
}

// Check for sleep during a stalled upload, queued request or quiet model.
// Idle grants have no polling work and are checked on the next access.
func (g DesktopGrant) watchExpiry(finished <-chan struct{}) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-finished:
			return
		case <-g.Context.Done():
			return
		case <-ticker.C:
			if g.Err() != nil {
				return
			}
		}
	}
}

// A grant admits one model operation at a time. The client can close a
// stream and reuse its grant while the old handler is still releasing the
// inference worker. Only one caller may wait for that cleanup.
type desktopSlot struct {
	admit sync.Mutex
	last  *desktopRun
}

type desktopRun struct {
	canceled    <-chan struct{}
	finished    chan struct{}
	interrupted bool // written before closing finished
}

func (run *desktopRun) available(ctx context.Context) bool {
	select {
	case <-run.finished:
		return true
	default:
	}

	// A new loopback connection can reach us just before net/http notices
	// the old socket closed. A genuinely concurrent request still gets busy.
	select {
	case <-run.canceled:
	case <-run.finished:
		return run.interrupted
	case <-ctx.Done():
		return false
	case <-time.After(25 * time.Millisecond):
		return false
	}

	select {
	case <-run.finished:
		return run.interrupted
	case <-ctx.Done():
		return false
	case <-time.After(2 * time.Second):
		return false
	}
}

func (g DesktopGrant) Begin(ctx context.Context) (finish func(), ok bool) {
	s := g.slot
	if !s.admit.TryLock() {
		return nil, false
	}
	defer s.admit.Unlock()
	if s.last != nil && !s.last.available(ctx) {
		return nil, false
	}
	if ctx.Err() != nil || g.Err() != nil {
		return nil, false
	}
	run := &desktopRun{canceled: ctx.Done(), finished: make(chan struct{})}
	s.last = run
	go g.watchExpiry(run.finished)
	return func() {
		run.interrupted = ctx.Err() != nil
		close(run.finished)
	}, true
}

type DesktopAccess struct {
	mu      sync.Mutex
	clock   Clock
	entries []*desktopEntry
}

func NewDesktopAccess(clock Clock) *DesktopAccess {
	if clock == nil {
		clock = time.Now
	}
	// Use the same wall time for every comparison and for Settings timestamps.
	return &DesktopAccess{clock: func() time.Time { return clock().Round(0) }}
}

func (a *DesktopAccess) removeLocked(id string) {
	now := a.clock()
	a.entries = slices.DeleteFunc(a.entries, func(e *desktopEntry) bool {
		if e.ID != id && now.Before(e.ExpiresAt) && (e.ctx == nil || e.ctx.Err() == nil) {
			return false
		}
		if e.cancel != nil {
			e.cancel()
		}
		return true
	})
}

func (a *DesktopAccess) Revoke(id string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.removeLocked(id)
}

func (a *DesktopAccess) Connections() []DesktopConnection {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.removeLocked("")
	result := make([]DesktopConnection, 0, len(a.entries))
	for _, e := range a.entries {
		info := e.DesktopConnection
		info.AwaitingConfirmation = e.Pending && e.redeemed
		info.Capabilities = slices.Clone(info.Capabilities)
		result = append(result, info)
	}
	return result
}

var ErrDesktopCapability = errors.New("unknown or repeated desktop capability")

func (a *DesktopAccess) Issue(label string, capabilities ...string) (DesktopConnection, string, error) {
	for i, capability := range capabilities {
		switch capability {
		case "ocr", "transcribe", "image", "search", "speech", "vision", "timing":
		default:
			return DesktopConnection{}, "", ErrDesktopCapability
		}
		if slices.Contains(capabilities[:i], capability) {
			return DesktopConnection{}, "", ErrDesktopCapability
		}
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	a.removeLocked("")
	if len(a.entries) >= maxDesktopConnections {
		return DesktopConnection{}, "", ErrDesktopLimit
	}
	code, err := secureToken()
	if err != nil {
		return DesktopConnection{}, "", err
	}
	info := DesktopConnection{Capabilities: slices.Clone(capabilities), ID: uuid.NewString(), Label: label, Pending: true, ExpiresAt: a.clock().Add(DesktopPairingTTL)}
	a.entries = append(a.entries, &desktopEntry{DesktopConnection: info, digest: sha256.Sum256([]byte(code))})
	info.Capabilities = slices.Clone(info.Capabilities)
	return info, code, nil
}

func (a *DesktopAccess) matchLocked(value string, redeemed bool) *desktopEntry {
	a.removeLocked("")
	digest := sha256.Sum256([]byte(value))
	for _, e := range a.entries {
		if e.redeemed == redeemed && subtle.ConstantTimeCompare(e.digest[:], digest[:]) == 1 {
			return e
		}
	}
	return nil
}

func (a *DesktopAccess) Redeem(code string) (string, bool) {
	return a.redeem(code, false)
}

// RedeemForConfirmation consumes the one-time code immediately. A client that
// loses the response cannot leave an active grant behind.
func (a *DesktopAccess) RedeemForConfirmation(code string) (string, bool) {
	return a.redeem(code, true)
}

func (a *DesktopAccess) redeem(code string, confirm bool) (string, bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	e := a.matchLocked(code, false)
	if e == nil {
		return "", false
	}
	token, err := secureToken()
	if err != nil {
		return "", false
	}
	e.digest = sha256.Sum256([]byte(token))
	e.redeemed = true
	if confirm {
		e.ExpiresAt = a.clock().Add(desktopConfirmationTTL)
	} else {
		a.activateLocked(e)
	}
	return token, true
}

func (a *DesktopAccess) activateLocked(e *desktopEntry) {
	e.Pending = false
	e.ExpiresAt = a.clock().Add(desktopGrantTTL)
	e.ctx, e.cancel = context.WithTimeout(context.Background(), desktopGrantTTL)
	e.slot = &desktopSlot{}
}

// Confirm can be retried without extending the grant or replacing its active slot.
func (a *DesktopAccess) Confirm(token string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	e := a.matchLocked(token, true)
	if e == nil {
		return false
	}
	if e.Pending {
		a.activateLocked(e)
	}
	return true
}

// Disconnect accepts either a provisional or an active bearer.
func (a *DesktopAccess) Disconnect(token string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	e := a.matchLocked(token, true)
	if e == nil {
		return false
	}
	a.removeLocked(e.ID)
	return true
}

func (a *DesktopAccess) Authorize(token string) (DesktopGrant, bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	e := a.matchLocked(token, true)
	if e == nil || e.Pending {
		return DesktopGrant{}, false
	}
	return DesktopGrant{
		Capabilities: slices.Clone(e.Capabilities), ID: e.ID, Context: e.ctx, slot: e.slot,
		clock: a.clock, expiresAt: e.ExpiresAt, cancel: e.cancel,
	}, true
}
