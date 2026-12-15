// Package phone owns short-lived grants. Only Launcher control requests can
// create, approve or replace a grant. Phone frames have a separate schema.
package phone

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"os"
	"os/exec"
	"slices"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/phonepeer"
)

const DefaultOrigin = "https://www.hicove.io"

type Control struct {
	Action         string   `json:"action"`
	Mode           string   `json:"mode"`
	Fingerprint    string   `json:"fingerprint"`
	Attempt        string   `json:"attempt"`
	Interface      string   `json:"interface"`
	Model          string   `json:"model"`
	Apps           []string `json:"apps"`
	GenerationApps []string `json:"generationApps"`
	SpeechApps     []string `json:"speechApps"`
	Code           string   `json:"code"`
}
type Choice struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	appruntime.PhoneModels
}
type Status struct {
	Mode         string   `json:"mode,omitempty"`
	Address      string   `json:"address,omitempty"`
	Certificate  []byte   `json:"certificate,omitempty"`
	Fingerprint  string   `json:"fingerprint,omitempty"`
	Attempt      string   `json:"attempt"`
	State        string   `json:"state"`
	URL          string   `json:"url"`
	Code         string   `json:"code"`
	Conversation string   `json:"conversation"`
	Models       []Choice `json:"models"`
	Apps         []Choice `json:"apps"`
	Expires      int64    `json:"expires"`
}

type Manager struct {
	mu      sync.Mutex
	chat    *chat.Service
	apps    *appruntime.Service
	current *session
	local   localSetup
	closed  bool
}

type session struct {
	ctx         context.Context
	cancel      context.CancelFunc
	done        chan struct{}
	chat        *chat.Service
	apps        *appruntime.Service
	copies      []appruntime.PhoneCopy
	approve     chan Control
	mu          sync.Mutex
	status      Status
	lease       time.Time
	sameNetwork func() bool
}

func New(c *chat.Service, a *appruntime.Service) *Manager { return &Manager{chat: c, apps: a} }

func (s *session) snapshot() Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status
}

// Called with s.mu held. The watchdog stops idle sessions, but a pending
// approval or command must also check its deadline before doing any work.
func (s *session) liveLocked(now time.Time) bool {
	return s.ctx.Err() == nil && now.Before(s.lease) && now.Unix() < s.status.Expires
}

func (m *Manager) Close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.closed = true
	m.local.discard()
	if s := m.current; s != nil {
		s.cancel()
		<-s.done
		m.current = nil
	}
}

func (m *Manager) Control(c Control) Status {
	m.mu.Lock()
	defer m.mu.Unlock()
	off := Status{State: "off"}
	s := m.current
	if m.closed {
		return off
	}
	if c.Action == "start" || c.Action == "prepare" {
		if m.local.preparing {
			return Status{State: "busy"}
		}
		if s != nil {
			select {
			case <-s.done:
			default:
				return Status{State: "busy"}
			}
		}
		if c.Action == "prepare" {
			if c.Mode != "local" || c.Interface == "" {
				return Status{State: "unavailable"}
			}
			return m.prepare(c.Interface)
		}
		if m.chat == nil || c.Interface == "" {
			return Status{State: "unavailable"}
		}
		config, failure := m.local.config(c)
		if failure != "" {
			return Status{State: failure}
		}
		ctx, cancel := context.WithCancel(context.Background())
		s = &session{ctx: ctx, cancel: cancel, done: make(chan struct{}), approve: make(chan Control, 1),
			chat: m.chat, apps: m.apps, copies: m.apps.PhoneCopies(), lease: time.Now().Add(10 * time.Second)}
		s.status = Status{State: "starting", Mode: "standard", Attempt: uuid.NewString(), Expires: time.Now().Add(120 * time.Second).Unix()}
		if config.Local != nil {
			s.status.Mode = "local"
			s.status.Address = config.Local.Address
			s.sameNetwork = func() bool {
				ip, err := m.local.address(c.Interface)
				return err == nil && ip.String() == config.Local.Address
			}
		}
		permissions := m.apps.PhoneModelsForCopies(s.copies)
		for _, a := range s.copies {
			s.status.Apps = append(s.status.Apps, Choice{ID: a.ID, Name: a.Name, PhoneModels: permissions[a.ID]})
		}
		models, _ := m.chat.LocalModels()
		for _, v := range models {
			if v.State == "installed" && v.RuntimeReady && localmodels.IsChatModel(v.ID) {
				s.status.Models = append(s.status.Models, Choice{ID: v.ID, Name: v.Name})
			}
		}
		if len(s.status.Models)+len(s.status.Apps) == 0 {
			cancel()
			if config.Local != nil {
				clear(config.Local.Key)
			}
			return Status{State: "empty"}
		}
		m.current = s
		go s.run(config)
		return s.snapshot()
	}
	if s == nil || c.Attempt == "" || c.Attempt != s.snapshot().Attempt {
		return off
	}
	if c.Action == "stop" {
		s.cancel()
		<-s.done
		off.Conversation = s.snapshot().Conversation
		m.current = nil
		return off
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	if !s.liveLocked(now) {
		s.cancel()
		if s.status.State == "addressChanged" || s.status.State == "network" || s.status.State == "ended" {
			return s.status
		}
		return Status{State: "ended", Attempt: s.status.Attempt, Conversation: s.status.Conversation}
	}
	if c.Action == "status" {
		s.lease = now.Add(10 * time.Second)
	} else if c.Action == "approve" && s.status.State == "compare" && c.Code == s.status.Code &&
		(c.Model != "" || len(c.Apps) > 0) && contains(s.status.Models, c.Model) && validSelection(s.status.Apps, c) {
		s.status.State = "approving"
		c.Apps = slices.Clone(c.Apps)
		c.GenerationApps = slices.Clone(c.GenerationApps)
		c.SpeechApps = slices.Clone(c.SpeechApps)
		s.approve <- c
	}
	return s.status
}

func validSelection(choices []Choice, approval Control) bool {
	available := make(map[string]Choice, len(choices))
	for _, choice := range choices {
		available[choice.ID] = choice
	}
	text, voice := make(map[string]bool), make(map[string]bool)
	for _, id := range approval.Apps {
		app, ok := available[id]
		if id == "" || !ok {
			return false
		}
		text[id], voice[id] = app.Generation != "", app.Speech
		delete(available, id)
	}
	subset := func(ids []string, allowed map[string]bool) bool {
		for _, id := range ids {
			if !allowed[id] {
				return false
			}
			delete(allowed, id)
		}
		return true
	}
	return subset(approval.GenerationApps, text) && subset(approval.SpeechApps, voice)
}

func contains(choices []Choice, id string) bool {
	return id == "" || slices.ContainsFunc(choices, func(c Choice) bool { return c.ID == id })
}

func (s *session) run(config phonepeer.Config) {
	if config.Local != nil {
		defer clear(config.Local.Key)
	}
	defer close(s.done)
	defer func() {
		s.cancel()
		s.mu.Lock()
		if s.status.State == "starting" && config.Local != nil {
			s.status.State = "network"
		} else if s.status.State != "addressChanged" {
			s.status.State = "ended"
		}
		s.status.Code = ""
		s.status.URL = ""
		s.mu.Unlock()
	}()
	exe, err := os.Executable()
	if err != nil {
		return
	}
	cmd := exec.CommandContext(s.ctx, exe, "--phone-peer")
	cmd.Env = []string{"LANG=C"}
	cmd.Dir = "/"
	input, err := cmd.StdinPipe()
	if err != nil {
		return
	}
	defer input.Close()
	output, err := cmd.StdoutPipe()
	if err != nil {
		return
	}
	if cmd.Start() != nil {
		return
	}
	defer func() { s.cancel(); _ = cmd.Wait() }()
	if json.NewEncoder(input).Encode(config) != nil {
		return
	}
	if config.Local != nil {
		clear(config.Local.Key)
	}
	events := make(chan phonepeer.Event, 16)
	go readEvents(s.ctx, output, events, s.cancel)
	s.handle(input, events)
}

func readEvents(ctx context.Context, r io.Reader, out chan<- phonepeer.Event, cancel context.CancelFunc) {
	defer cancel()
	scanner := bufio.NewScanner(r)
	for scanner.Scan() {
		var event phonepeer.Event
		if json.Unmarshal(scanner.Bytes(), &event) != nil {
			return
		}
		select {
		case out <- event:
		case <-ctx.Done():
			return
		}
	}
}

func (s *session) handle(input io.Writer, events <-chan phonepeer.Event) {
	link := &connection{session: s, out: input, turns: make(map[string]turn)}
	defer link.close()
	go s.watchLease()
	idle := time.NewTicker(time.Second)
	defer idle.Stop()
	for {
		select {
		case <-s.ctx.Done():
			return
		case <-idle.C:
			if s.sameNetwork != nil && !s.sameNetwork() {
				s.mu.Lock()
				s.status.State = "addressChanged"
				s.mu.Unlock()
				return
			}
			if !link.grantsValid() {
				return
			}
			if link.timedOut(time.Now()) {
				return
			}
		case a := <-s.approve:
			if !s.live() {
				return
			}
			msg := response{Kind: "allowed"}
			for _, c := range s.snapshot().Models {
				if c.ID == a.Model {
					link.model = c.ID
					msg.Model = c.Name
				}
			}
			if !link.grantApps(a, &msg) || (msg.Model == "" && len(msg.Apps) == 0) {
				return
			}
			s.mu.Lock()
			if !s.liveLocked(time.Now()) {
				s.mu.Unlock()
				return
			}
			s.status.State = "connected"
			s.status.URL = ""
			s.status.Code = ""
			s.status.Expires = time.Now().Add(2 * time.Hour).Unix()
			s.mu.Unlock()
			link.active = time.Now()
			link.seen = link.active
			link.writeApproval(msg)
		case event := <-events:
			if !s.live() || link.timedOut(time.Now()) {
				return
			}
			current := s.snapshot()
			switch {
			case event.URL != "" && current.State == "starting":
				s.mu.Lock()
				s.status.URL = event.URL
				s.status.State = "scan"
				s.mu.Unlock()
			case event.Open && current.State == "scan":
				digits, err := rand.Int(rand.Reader, big.NewInt(1000000))
				if err != nil {
					return
				}
				code := fmt.Sprintf("%06d", digits.Int64())
				s.mu.Lock()
				s.status.URL = ""
				s.status.Code = code
				s.status.State = "compare"
				s.mu.Unlock()
				link.write(response{Kind: "compare", Code: code})
			case len(event.Data) > 0 && current.State == "connected":
				if link.command(event.Data) != nil {
					return
				}
			default:
				return
			}
		case result := <-link.taskResults:
			if link.finishAppTask(result) != nil {
				return
			}
		case event, ok := <-link.stream:
			if !ok {
				link.stream = nil
				link.settle()
			} else {
				link.delta(event)
			}
		case <-link.check:
			link.check = nil
			link.settle()
		}
	}
}

func (s *session) live() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.liveLocked(time.Now())
}

func (s *session) watchLease() {
	tick := time.NewTicker(250 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-s.ctx.Done():
			return
		case <-tick.C:
			if !s.live() {
				s.cancel()
				return
			}
		}
	}
}

var errInvalid = errors.New("invalid phone message")
