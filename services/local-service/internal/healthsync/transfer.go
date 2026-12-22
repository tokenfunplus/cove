package healthsync

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"image/jpeg"
	"math/big"
	"net"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/ssh"
)

// Only the trusted host receives the code. An App sees one reviewed summary.
type Pairing struct {
	Code        string `json:"code,omitempty"`
	Ticket      string `json:"ticket,omitempty"`
	Fingerprint string `json:"fingerprint"`
}
type Summary struct {
	Day    string         `json:"day"`
	Review bool           `json:"review"`
	Values map[string]any `json:"values"`
	Photo  string         `json:"photo,omitempty"`
}
type inbox struct {
	expires time.Time
	sync.Mutex
	receipt uint64
	summary Summary
	stage   string
	paired  bool
}

func (i *inbox) status(stage string) { i.Lock(); defer i.Unlock(); i.stage = stage }
func (i *inbox) receive(now time.Time, review bool, steps, kg, active, km, minutes any, photo string) error {
	values := map[string]any{}
	if steps != nil {
		values["steps"] = steps
	}
	if kg != nil {
		values["kg"] = kg
	}
	for k, v := range map[string]any{"active": active, "km": km, "minutes": minutes} {
		if v == nil {
			continue
		}
		s := strings.TrimSpace(normalize(fmt.Sprint(v)))
		if s == "" || s == "-" {
			continue
		}
		value, err := strconv.ParseFloat(strings.ReplaceAll(s, ",", "."), 64)
		if err != nil || !decimal.MatchString(s) || value < 0 || value > map[string]float64{"active": 30000, "km": 500, "minutes": 1440}[k] {
			return invalidField("format")
		}
		values[k] = value
	}
	if photo != "" {
		raw, err := base64.StdEncoding.DecodeString(photo)
		if err != nil || len(raw) > 380000 {
			return invalidField("format")
		}
		cfg, err := jpeg.DecodeConfig(bytes.NewReader(raw))
		if err != nil || cfg.Width > 4096 || cfg.Height > 4096 {
			return invalidField("format")
		}
	}
	if len(values) == 0 && photo == "" {
		return invalidField("empty")
	}
	i.Lock()
	defer i.Unlock()
	day := now.Format(time.DateOnly)
	if i.summary.Day != "" && i.summary.Day != day {
		return invalidField("wrongDay")
	}
	i.receipt++
	i.summary.Day = day
	i.summary.Review = i.summary.Review || review
	if i.summary.Values == nil {
		i.summary.Values = map[string]any{}
	}
	for k, v := range values {
		i.summary.Values[k] = v
	}
	if photo != "" {
		i.summary.Photo = photo
	}
	return nil
}

type Session struct {
	Owner, Instance, Request string
	Revision, Generation     uint64
}

const transferWindow = 5 * time.Minute

type Manager struct {
	mu        sync.Mutex
	session   Session
	stop      context.CancelFunc
	pending   *inbox
	done      chan struct{}
	discarded map[Session]time.Time
}

// A discard can acquire the lifecycle lock before the start it cancels.
// Block that identity for one transfer window without storing inbox contents.
// Called with m.mu held.
func (m *Manager) rememberDiscard(s Session) {
	if m.discarded == nil {
		m.discarded = make(map[Session]time.Time)
	}
	now := time.Now()
	if now.Before(m.discarded[s]) {
		return
	}
	const limit = 256
	var oldest Session
	var earliest time.Time
	for id, until := range m.discarded {
		if !now.Before(until) {
			delete(m.discarded, id)
		} else if earliest.IsZero() || until.Before(earliest) {
			oldest, earliest = id, until
		}
	}
	if len(m.discarded) >= limit {
		delete(m.discarded, oldest)
	}
	m.discarded[s] = now.Add(transferWindow)
}

func (m *Manager) Start(s Session, path string) (Pairing, error) {
	return m.startWiFi(s, path, false)
}

// StartPaired issues a one-use SSH username for the approved phone host.
// Manual codes are never accepted by this receiver.
func (m *Manager) StartPaired(s Session, path string) (Pairing, error) {
	return m.startWiFi(s, path, true)
}

func (m *Manager) startWiFi(s Session, path string, paired bool) (Pairing, error) {
	// Mac Wi-Fi adapters normally use en0 or en1. Do not bind a wildcard,
	// virtual network or VPN interface. Determine Wi-Fi via macOS networksetup.
	device, err := wifi()
	if err != nil {
		return Pairing{}, err
	}
	network, err := Network(device)
	if err != nil || !network.IP.IsPrivate() {
		return Pairing{}, errors.New("connect to a private Wi-Fi network first")
	}
	return m.start(s, path, network, 47962, paired)
}
func (m *Manager) start(s Session, path string, network *net.IPNet, port int, paired bool) (Pairing, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if time.Now().Before(m.discarded[s]) {
		return Pairing{}, errors.New("transfer already discarded")
	}
	if m.pending != nil {
		return Pairing{}, errors.New("finish or cancel the current transfer first")
	}
	key, err := HostSigner(path)
	if err != nil {
		return Pairing{}, errors.New("cannot load the private transfer identity")
	}
	pairing := Pairing{Fingerprint: ssh.FingerprintSHA256(key.PublicKey())}
	var pin string
	if paired {
		pin = rand.Text()
		pairing.Ticket = pin
	} else {
		n, err := rand.Int(rand.Reader, big.NewInt(90000000))
		if err != nil {
			return Pairing{}, err
		}
		pin = strconv.Itoa(10000000 + int(n.Int64()))
		pairing.Code = pin
	}
	ln, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: network.IP, Port: port})
	if err != nil {
		return Pairing{}, errors.New("the Wi-Fi transfer port is unavailable")
	}
	ctx, stop := context.WithTimeout(context.Background(), transferWindow)
	expires, _ := ctx.Deadline()
	pending := &inbox{paired: paired, expires: expires}
	done := make(chan struct{})
	m.session = s
	m.stop = stop
	m.pending = pending
	m.done = done
	server := &receiver{inbox: pending, code: pin, singleUse: paired}
	go func() {
		defer stop()
		_ = server.Serve(ctx, ln, key, network)
		close(done)
		m.mu.Lock()
		defer m.mu.Unlock()
		if m.pending == pending {
			m.pending = nil
			m.stop = nil
			m.session = Session{}
		}
	}()
	return pairing, nil
}
func (m *Manager) Finish(s Session, accept bool, receipt uint64) (Summary, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.pending == nil || m.session != s {
		if !accept && receipt == 0 {
			m.rememberDiscard(s)
		}
		return Summary{}, errors.New("transfer expired or closed")
	}
	m.stop()
	<-m.done
	p := m.pending
	m.pending = nil
	m.stop = nil
	m.session = Session{}
	if !accept {
		return Summary{}, nil
	}
	if !time.Now().Before(p.expires) {
		return Summary{}, errors.New("transfer expired or closed")
	}
	if p.summary.Day == "" {
		if msg := fieldMessages[invalidField(p.stage)]; msg != "" {
			return Summary{}, errors.New(msg)
		}
		return Summary{}, errors.New("no summary received; run the shortcut before finishing")
	}
	if receipt == 0 || receipt != p.receipt {
		return Summary{}, errors.New("new data arrived during approval; start a new transfer to review it")
	}
	return p.summary, nil
}
func (m *Manager) Revoke(id string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.pending != nil && m.session.Instance == id {
		m.stop()
		<-m.done
		m.pending = nil
		m.session = Session{}
		m.stop = nil
	}
}

var decimal = regexp.MustCompile(`^[0-9]{1,5}([.,][0-9]{1,5})?$`)

func wifi() (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	listing, err := exec.CommandContext(ctx, "/usr/sbin/networksetup", "-listallhardwareports").Output()
	if err == nil {
		for _, block := range strings.Split(string(listing), "\n\n") {
			if !strings.Contains(block, "Hardware Port: Wi-Fi\n") {
				continue
			}
			for _, line := range strings.Split(block, "\n") {
				if strings.HasPrefix(line, "Device: en") {
					return strings.TrimSpace(strings.TrimPrefix(line, "Device: ")), nil
				}
			}
		}
	}
	return "", errors.New("no Wi-Fi interface found on this Mac")
}

// Progress is for the trusted approval sheet. Keep measurements and photos
// private until the owner ends the session and explicitly shares them.
type Progress struct {
	Receipt uint64   `json:"receipt"`
	Fields  []string `json:"fields"`
	Message string   `json:"message"`
	Busy    bool     `json:"busy"`
}

func (m *Manager) Status(s Session) (Progress, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	p := m.pending
	if p == nil || m.session != s || !time.Now().Before(p.expires) {
		return Progress{}, errors.New("transfer expired or closed")
	}
	p.Lock()
	defer p.Unlock()
	state := Progress{Receipt: p.receipt, Fields: []string{}, Message: fieldMessages[invalidField(p.stage)]}
	for _, k := range []string{"steps", "kg", "active", "km", "minutes"} {
		if _, ok := p.summary.Values[k]; ok {
			state.Fields = append(state.Fields, k)
		}
	}
	if p.summary.Photo != "" {
		state.Fields = append(state.Fields, "photo")
	}
	switch p.stage {
	case "connecting", "paired", "receiving":
		state.Message = "Receiving from iPhone…"
		state.Busy = true
	case "authentication":
		if p.paired {
			state.Message = "Sign-in failed. Tap Run on this page to sign in automatically. If it fails again, cancel and start a new transfer."
		} else {
			state.Message = "Pairing failed. Check the current eight-digit shortcut code."
		}
	case "handshake":
		state.Message = "Connection failed. Check the shortcut host and fingerprint."
	case "checked":
		state.Message = "Connected. Run a measurement shortcut now."
	case "command", "input":
		state.Message = "Check the shortcut’s SSH action and its input."
	case "saved", "review":
		state.Message = "Received. Run another shortcut or review the transfer."
		if p.paired {
			state.Message = "Ready for review."
		}
	}
	return state, nil
}
