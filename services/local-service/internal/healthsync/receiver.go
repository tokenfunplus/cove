package healthsync

import (
	"bufio"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"golang.org/x/crypto/ssh"
)

// The only supported request is one reviewed, same-day summary on stdin.
// Never interpret a command line, provide a shell, or accept forwarding.
const action = "cove-health-v1"
const statusTable = "CREATE TABLE IF NOT EXISTS sync_progress(slot INTEGER PRIMARY KEY, stage TEXT NOT NULL)"
const checkMessage = `{"schema":"cove.check/1"}`
const reviewTable = "CREATE TABLE IF NOT EXISTS date_review(slot INTEGER PRIMARY KEY, revision TEXT NOT NULL, day TEXT NOT NULL, steps INTEGER, kg REAL, received TEXT NOT NULL)"
const schema = "CREATE TABLE IF NOT EXISTS daily_health(day TEXT PRIMARY KEY, steps INTEGER, kg REAL, received TEXT NOT NULL)"

type pairingAttempts struct {
	count int
	reset time.Time
}

type receiver struct {
	inbox     *inbox
	db        *persistence.AppDatabase
	code      string
	mu        sync.Mutex
	device    string
	failures  map[string]pairingAttempts
	singleUse bool
}

// Only fixed diagnostic codes travel to the local preview. Never persist
// client errors, IP addresses, pairing codes or unvalidated request bodies.
func (r *receiver) progress(ctx context.Context, stage string) {
	if r.inbox != nil {
		r.inbox.status(stage)
		return
	}
	_, _ = r.db.SQL(ctx, r.db.Generation(), persistence.AppSQLStatement{
		SQL: "INSERT OR REPLACE INTO sync_progress(slot,stage) VALUES(1,?)", Params: []any{stage},
	}, false)
}

// Only these fixed categories may be shown to the user. Never log the payload.
type invalidField string

func (f invalidField) Error() string { return string(f) }

var pendingDate = errors.New("date confirmation required")

var fieldMessages = map[invalidField]string{
	"format":   "Invalid JSON. Check the Text action before SSH.",
	"version":  "Unexpected summary type. Use Cove Steps or Cove Weight.",
	"date":     "The shortcut date is unreadable. Check Format Date on the iPhone.",
	"wrongDay": "The date differs from today on this Mac. Check both devices' time zones.",
	"steps":    "Check steps. Use whole digits without a unit, or skip this field.",
	"mass":     "Check weight. Enter a positive number in kg without a unit.",
	"empty":    "No measurements. Check that Shortcuts can read today's Health samples.",
}

var groupedSteps = regexp.MustCompile(`^[1-9][0-9]{0,2}[, \x{00a0}\x{202f}][0-9]{3}$`)
var wholeSteps = regexp.MustCompile(`^[0-9]{1,6}$`)
var massValue = regexp.MustCompile(`^[0-9]{1,4}([.,][0-9]{1,3})?$`)

// Shortcuts can render numbers using localized digits and grouping.
func normalize(s string) string {
	return strings.TrimSpace(strings.Map(func(ch rune) rune {
		switch {
		case ch >= '\uff10' && ch <= '\uff19':
			return ch - '\uff10' + '0'
		case ch == '\uff0c':
			return ','
		case ch == '\uff0e':
			return '.'
		case ch == '\u200e' || ch == '\u200f':
			return -1
		}
		return ch
	}, s))
}

func number(value string, mass bool) (any, error) {
	s := normalize(value)
	if s == "" || s == "-" {
		return nil, nil
	}
	if !mass {
		s = strings.TrimSpace(strings.TrimSuffix(strings.TrimSuffix(strings.TrimSuffix(s, "\u6b65"), " steps"), " step"))
		if left, right, ok := strings.Cut(s, "."); ok && len(right) > 0 && strings.Trim(right, "0") == "" {
			s = left
		}
		if groupedSteps.MatchString(s) {
			s = strings.Map(func(c rune) rune {
				if c >= '0' && c <= '9' {
					return c
				}
				return -1
			}, s)
		}
		v, err := strconv.ParseInt(s, 10, 64)
		if !wholeSteps.MatchString(s) || err != nil || v > 250000 {
			return nil, invalidField("steps")
		}
		return v, nil
	}
	s = strings.TrimSpace(strings.TrimSuffix(s, " kg"))
	v, err := strconv.ParseFloat(strings.ReplaceAll(s, ",", "."), 64)
	if !massValue.MatchString(s) || err != nil || v <= 0 || v > 1000 {
		return nil, invalidField("mass")
	}
	return v, nil
}

func validateDay(text string, now time.Time) error {
	day := normalize(text)
	if stamp, err := time.Parse(time.RFC3339, day); err == nil {
		if stamp.In(now.Location()).Format(time.DateOnly) != now.Format(time.DateOnly) {
			return invalidField("wrongDay")
		}
		return nil
	}
	for _, layout := range []string{"2006-1-2", "2006/1/2", "2006.1.2", "2006\u5e741\u67082\u65e5", "Jan 2, 2006", "January 2, 2006", "2 Jan 2006", "2006-1-2 15:04", "2006-1-2 15:04:05", "2006/1/2 15:04", "2006/1/2 15:04:05", "2006\u5e741\u67082\u65e5 15:04", "2006\u5e741\u67082\u65e5 15:04:05"} {
		if d, err := time.Parse(layout, day); err == nil {
			if d.Format(time.DateOnly) != now.Format(time.DateOnly) {
				return invalidField("wrongDay")
			}
			return nil
		}
	}
	return invalidField("date")
}

func (r *receiver) save(ctx context.Context, payload string, now time.Time) error {
	var body struct {
		Version  string `json:"schema"`
		Day      string `json:"day"`
		Steps    any    `json:"steps"`
		Weight   any    `json:"kg"`
		Active   any    `json:"active"`
		Distance any    `json:"km"`
		Minutes  any    `json:"minutes"`
		Photo    string `json:"photo"`
	}
	d := json.NewDecoder(strings.NewReader(payload))
	d.DisallowUnknownFields()
	d.UseNumber()
	if d.Decode(&body) != nil || d.Decode(new(any)) != io.EOF {
		return invalidField("format")
	}
	if body.Version != "cove.health/1" {
		return invalidField("version")
	}
	dayErr := validateDay(body.Day, now)
	if dayErr == invalidField("wrongDay") {
		return dayErr
	}
	parse := func(v any, mass bool) (any, error) {
		switch n := v.(type) {
		case string:
			return number(n, mass)
		case json.Number:
			return number(n.String(), mass)
		case nil:
			return nil, nil
		}
		return nil, invalidField("format")
	}
	steps, err := parse(body.Steps, false)
	if err != nil {
		return err
	}
	kg, err := parse(body.Weight, true)
	if err != nil {
		return err
	}
	if r.inbox != nil {
		return r.inbox.receive(now, dayErr != nil, steps, kg, body.Active, body.Distance, body.Minutes, body.Photo)
	}
	if steps == nil && kg == nil {
		return invalidField("empty")
	}
	args := []any{now.Format(time.DateOnly), steps, kg, now.Format(time.RFC3339)}
	if dayErr != nil {
		// Keep only validated numbers in the temporary preview. Never let a
		// missing or unreadable phone date silently pick a journal day.
		_, err = r.db.SQL(ctx, r.db.Generation(), persistence.AppSQLStatement{
			SQL:    "INSERT OR REPLACE INTO date_review(slot,revision,day,steps,kg,received) VALUES(1,lower(hex(randomblob(16))),?,?,?,?)",
			Params: args,
		}, false)
		if err != nil {
			return err
		}
		return pendingDate
	}
	return r.db.Transaction(ctx, r.db.Generation(), []persistence.AppSQLStatement{
		{SQL: "DELETE FROM date_review"},
		{SQL: "INSERT INTO daily_health(day,steps,kg,received) VALUES(?,?,?,?) ON CONFLICT(day) DO UPDATE SET steps=coalesce(excluded.steps,steps), kg=coalesce(excluded.kg,kg), received=excluded.received", Params: args},
	})
}

// Shortcuts supplies the session code as its SSH user. Bind the first key
// only after proof of private key possession, never on a public key probe.
func (r *receiver) allow(meta ssh.ConnMetadata, key ssh.PublicKey) (*ssh.Permissions, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	// A failed pairing must not lock unrelated phones out of the receiver.
	addr, ok := meta.RemoteAddr().(*net.TCPAddr)
	if !ok || r.code == "" {
		return nil, errors.New("pairing rejected")
	}
	now, source := time.Now(), addr.IP.String()
	attempt := r.failures[source]
	if !now.Before(attempt.reset) {
		attempt = pairingAttempts{reset: now.Add(time.Minute)}
	}
	if attempt.count >= 10 {
		return nil, errors.New("pairing rejected")
	}
	if subtle.ConstantTimeCompare([]byte(meta.User()), []byte(r.code)) != 1 {
		if r.failures == nil {
			r.failures = make(map[string]pairingAttempts)
		}
		for ip, old := range r.failures {
			if !now.Before(old.reset) {
				delete(r.failures, ip)
			}
		}
		attempt.count++
		r.failures[source] = attempt
		return nil, errors.New("pairing rejected")
	}
	fp := ssh.FingerprintSHA256(key)
	if r.device != "" && (r.singleUse || r.device != fp) {
		return nil, errors.New("pairing rejected")
	}
	return &ssh.Permissions{Extensions: map[string]string{"phone": fp}}, nil
}

// Some clients pretty-print JSON. Accept line breaks up to the bounded
// object terminator without requiring SSH clients to close stdin.
func readSummary(input io.Reader) (string, error) {
	reader := bufio.NewReader(input)
	var b strings.Builder
	for line := 0; ; line++ {
		if line > 64 {
			return "", invalidField("format")
		}
		part, err := reader.ReadString('\n')
		b.WriteString(part)
		raw := strings.TrimSpace(strings.TrimPrefix(b.String(), "\ufeff"))
		if err != nil || (raw != "" && (!strings.HasPrefix(raw, "{") || strings.HasSuffix(raw, "}"))) {
			return b.String(), err
		}
	}
}

func (r *receiver) handle(ctx context.Context, conn net.Conn, cfg *ssh.ServerConfig) {
	defer conn.Close()
	quit := context.AfterFunc(ctx, func() { conn.Close() })
	defer quit()
	conn.SetDeadline(time.Now().Add(60 * time.Second))
	r.progress(ctx, "connecting")
	session, channels, requests, err := ssh.NewServerConn(conn, cfg)
	if err != nil {
		stage := "handshake"
		var auth *ssh.ServerAuthError
		if errors.As(err, &auth) {
			stage = "authentication"
		}
		r.progress(ctx, stage)
		return
	}
	defer session.Close()
	r.mu.Lock()
	phone := session.Permissions.Extensions["phone"]
	// Two simultaneous handshakes can pass the key probe before either
	// finishes. Consume a paired ticket atomically after proof of possession.
	allowed := phone != "" && (r.device == "" || (!r.singleUse && r.device == phone))
	if allowed {
		r.device = phone
		if r.singleUse {
			r.code = ""
		}
	}
	r.mu.Unlock()
	if !allowed {
		return
	}
	r.progress(ctx, "paired")
	go ssh.DiscardRequests(requests)
	ch, ok := <-channels
	if !ok {
		return
	}
	if ch.ChannelType() != "session" {
		ch.Reject(ssh.Prohibited, "Session required")
		return
	}
	stream, reqs, err := ch.Accept()
	if err != nil {
		return
	}
	defer stream.Close()
	for req := range reqs {
		var exec struct{ Command string }
		if req.Type != "exec" || ssh.Unmarshal(req.Payload, &exec) != nil || strings.TrimSpace(exec.Command) != action {
			if req.Type == "exec" {
				r.progress(ctx, "command")
			}
			req.Reply(false, nil)
			continue
		}
		req.Reply(true, nil)
		go ssh.DiscardRequests(reqs)
		r.progress(ctx, "receiving")
		conn.SetDeadline(time.Now().Add(12 * time.Second))
		limit := 512
		if r.inbox != nil {
			limit = 512 << 10
		}
		// Accommodate clients that send EOF and those that keep stdin open.
		line, readErr := readSummary(io.LimitReader(stream, int64(limit+1)))
		if len(line) <= limit {
			line = strings.TrimPrefix(line, "\ufeff")
		}
		result := "No data saved. Check the Text input on the SSH action."
		status := uint32(1)
		stage := "input"
		if len(line) <= limit && (readErr == nil || readErr == io.EOF) && strings.TrimSpace(line) == checkMessage {
			result = "Cove connection OK. No health data sent."
			status = 0
			stage = "checked"
		} else if len(line) <= limit && (readErr == nil || readErr == io.EOF) && strings.TrimSpace(line) != "" {
			stage = "format"
			err = r.save(ctx, line, time.Now())
			if err == nil {
				stage = "saved"
				result = "Saved today's summary in Cove Health P0."
				if r.inbox != nil {
					result = "Received. Finish the transfer in Cove on your Mac."
					if r.singleUse {
						result = "Received. Return to the browser on this iPhone to review and save."
					}
				}
				status = 0
			} else if errors.Is(err, pendingDate) {
				stage = "review"
				result = "Received. Confirm today's date on your Mac to save."
				status = 0
			} else if field, ok := err.(invalidField); ok {
				stage = string(field)
				result = "No data saved. " + fieldMessages[field]
			} else {
				stage = "storage"
				result = "Storage unavailable. Check the Mac preview."
			}
		}
		r.progress(ctx, stage)
		io.WriteString(stream, result+"\n")
		stream.SendRequest("exit-status", false, ssh.Marshal(struct{ Code uint32 }{status}))
		return
	}
}

// Bound work before authentication. Allow a phone to retry while its previous
// connection is winding down, but keep capacity available to other sources.
type receiverSlots struct {
	mu      sync.Mutex
	sources [4]string
}

func (s *receiverSlots) reserve(source string) func() {
	s.mu.Lock()
	defer s.mu.Unlock()
	free, used := -1, 0
	for i, active := range s.sources {
		if active == "" {
			free = i
		} else if active == source {
			used++
		}
	}
	if source == "" || free < 0 || used >= 2 {
		return nil
	}
	s.sources[free] = source
	return func() {
		s.mu.Lock()
		s.sources[free] = ""
		s.mu.Unlock()
	}
}

func (r *receiver) Serve(ctx context.Context, listener net.Listener, key ssh.Signer, lannet *net.IPNet) error {
	cfg := &ssh.ServerConfig{PublicKeyCallback: r.allow, MaxAuthTries: 3}
	cfg.AddHostKey(key)
	var wg sync.WaitGroup
	defer wg.Wait()
	var slots receiverSlots
	stop := context.AfterFunc(ctx, func() { listener.Close() })
	defer stop()
	for {
		c, err := listener.Accept()
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			return err
		}
		remote, ok := c.RemoteAddr().(*net.TCPAddr)
		if !ok || !lannet.Contains(remote.IP) {
			c.Close()
			continue
		}
		release := slots.reserve(remote.IP.String())
		if release == nil {
			c.Close()
			continue
		}
		wg.Go(func() {
			defer release()
			r.handle(ctx, c, cfg)
		})
	}
}
func Network(name string) (*net.IPNet, error) {
	iface, err := net.InterfaceByName(name)
	if err != nil {
		return nil, err
	}
	addrs, err := iface.Addrs()
	if err != nil {
		return nil, err
	}
	for _, addr := range addrs {
		n, ok := addr.(*net.IPNet)
		if ok && n.IP.To4() != nil && (n.IP.IsPrivate() || n.IP.IsLoopback()) {
			return n, nil
		}
	}
	return nil, errors.New("no private IPv4 address on the selected interface")
}

func HostSigner(file string) (ssh.Signer, error) {
	seed, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) {
		seed = make([]byte, ed25519.SeedSize)
		rand.Read(seed)
		f, err := os.OpenFile(file, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return nil, err
		}
		_, err = f.Write(seed)
		closeErr := f.Close()
		if err != nil {
			return nil, err
		}
		if closeErr != nil {
			return nil, closeErr
		}
	} else if err != nil {
		return nil, err
	}
	info, err := os.Lstat(file)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || len(seed) != ed25519.SeedSize {
		return nil, errors.New("invalid or unprotected host key")
	}
	return ssh.NewSignerFromKey(ed25519.NewKeyFromSeed(seed))
}

func Messages() map[invalidField]string { return fieldMessages }
func PreviewTables() []persistence.AppSQLStatement {
	return []persistence.AppSQLStatement{{SQL: schema}, {SQL: statusTable}, {SQL: reviewTable}}
}
func Preview(db *persistence.AppDatabase, pin string) *receiver { return &receiver{db: db, code: pin} }
