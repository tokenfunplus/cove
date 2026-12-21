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
	Reason            string   `json:"reason,omitempty"`
	HealthApps        []string `json:"healthApps,omitempty"`
	CameraApps        []string `json:"cameraApps,omitempty"`
	VisionApps        []string `json:"visionApps,omitempty"`
	OCRApps           []string `json:"ocrApps,omitempty"`
	TranscriptionApps []string `json:"transcriptionApps,omitempty"`

	Action         string   `json:"action"`
	Mode           string   `json:"mode"`
	Fingerprint    string   `json:"fingerprint"`
	Attempt        string   `json:"attempt"`
	Interface      string   `json:"interface"`
	Model          string   `json:"model"`
	Apps           []string `json:"apps"`
	EditApps       []string `json:"editApps,omitempty"`
	DeleteApps     []string `json:"deleteApps,omitempty"`
	GenerationApps []string `json:"generationApps"`
	SpeechApps     []string `json:"speechApps"`
	Code           string   `json:"code"`
}
type Choice struct {
	Health bool   `json:"health,omitempty"`
	Camera bool   `json:"camera,omitempty"`
	ID     string `json:"id"`
	Name   string `json:"name"`
	appruntime.PhoneModels
}
type Status struct {
	Reason       string   `json:"reason,omitempty"`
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
	returnTab    returnTab
	recovery     string
	ctx          context.Context
	cancel       context.CancelFunc
	done         chan struct{}
	chat         *chat.Service
	apps         *appruntime.Service
	copies       []appruntime.PhoneCopy
	approve      chan Control
	mu           sync.Mutex
	status       Status
	lease        time.Time
	networkState func() string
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
	if s.ctx.Err() != nil || s.status.Reason != "" {
		return false
	}
	switch {
	case !now.Before(s.lease):
		s.status.Reason = "launcher"
	case now.Unix() >= s.status.Expires:
		if s.status.State == "connected" {
			s.status.Reason = "duration"
		} else {
			s.status.Reason = "invitation"
		}
	default:
		return true
	}
	return false
}

func (s *session) recordEnd(reason string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.status.Reason == "" {
		s.status.Reason = reason
	}
}

func stopReason(reason string) string {
	switch reason {
	case "lock", "sleep", "window", "network", "userSwitch":
		return reason
	}
	return "mac"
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
				m.local.retire(s)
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
			s.returnTab = returnTab{fingerprint: c.Fingerprint, iface: c.Interface}
			s.recovery = rand.Text()
			config.Local.Recovery = s.recovery
			s.status.Address = config.Local.Address
			s.networkState = func() string {
				ip, err := m.local.address(c.Interface)
				if err != nil || ip == nil {
					return "network"
				}
				if ip.String() != config.Local.Address {
					return "addressChanged"
				}
				return ""
			}
		}
		permissions := m.apps.PhoneModelsForCopies(s.copies)
		for _, a := range s.copies {
			s.status.Apps = append(s.status.Apps, Choice{ID: a.ID, Name: a.Name, Health: config.Local != nil && a.CanReceive,
				Camera: a.CanCapture, PhoneModels: permissions[a.ID]})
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
		s.recordEnd(stopReason(c.Reason))
		s.cancel()
		<-s.done
		m.local.retire(s)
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
		return Status{State: "ended", Attempt: s.status.Attempt, Conversation: s.status.Conversation, Reason: s.status.Reason}
	}
	if c.Action == "status" {
		s.lease = now.Add(10 * time.Second)
	} else if c.Action == "approve" && s.status.State == "compare" && c.Code == s.status.Code &&
		(c.Model != "" || len(c.Apps) > 0) && contains(s.status.Models, c.Model) && validSelection(s.status.Apps, c) {
		s.status.State = "approving"
		c.Apps = slices.Clone(c.Apps)
		c.EditApps = slices.Clone(c.EditApps)
		c.DeleteApps = slices.Clone(c.DeleteApps)
		c.GenerationApps = slices.Clone(c.GenerationApps)
		c.SpeechApps = slices.Clone(c.SpeechApps)
		c.HealthApps = slices.Clone(c.HealthApps)
		c.CameraApps = slices.Clone(c.CameraApps)
		c.VisionApps = slices.Clone(c.VisionApps)
		c.OCRApps = slices.Clone(c.OCRApps)
		c.TranscriptionApps = slices.Clone(c.TranscriptionApps)

		s.approve <- c
	}
	return s.status
}

func validSelection(choices []Choice, approval Control) bool {
	available := make(map[string]Choice, len(choices))
	for _, choice := range choices {
		available[choice.ID] = choice
	}
	editable, deletable := map[string]bool{}, map[string]bool{}
	health, camera := map[string]bool{}, map[string]bool{}
	vision, ocr, transcription := map[string]bool{}, map[string]bool{}, map[string]bool{}
	text, voice := make(map[string]bool), make(map[string]bool)
	for _, id := range approval.Apps {
		app, ok := available[id]
		if id == "" || !ok {
			return false
		}
		editable[id] = true
		deletable[id] = slices.Contains(approval.EditApps, id)
		health[id] = app.Health
		camera[id] = app.Camera
		vision[id], ocr[id], transcription[id] = app.Vision != "", app.OCR != "", app.Transcription != ""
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
	return subset(approval.EditApps, editable) && subset(approval.DeleteApps, deletable) &&
		subset(approval.HealthApps, health) && subset(approval.CameraApps, camera) &&
		subset(approval.VisionApps, vision) && subset(approval.OCRApps, ocr) &&
		subset(approval.TranscriptionApps, transcription) && subset(approval.GenerationApps, text) && subset(approval.SpeechApps, voice)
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
	// Cancel the grant immediately. Give the transport a bounded chance to
	// deliver a fixed reason on the existing channel before killing it.
	kill := cmd.Cancel
	cmd.WaitDelay = 200 * time.Millisecond
	cmd.Cancel = func() error {
		status := s.snapshot()
		if status.State != "connected" || status.Reason == "" || status.Reason == "phone" {
			return kill()
		}
		go func() {
			_ = json.NewEncoder(input).Encode(response{Kind: "ended", State: status.Reason})
		}()
		return nil
	}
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

// A temporary loss of the original interface cannot admit a new phone.
// Its existing sockets remain bound and subject to the silence deadline.
func (s *session) networkFailure(approved bool) string {
	if s.networkState == nil {
		return ""
	}
	reason := s.networkState()
	if approved && reason == "network" {
		return ""
	}
	return reason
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
			if reason := s.networkFailure(!link.active.IsZero()); reason != "" {
				s.recordEnd(reason)
				return
			}
			if !link.grantsValid() {
				s.recordEnd("permissions")
				return
			}
			if reason := link.timeoutReason(time.Now()); reason != "" {
				s.recordEnd(reason)
				return
			}
		case a := <-s.approve:
			if !s.live() {
				return
			}
			msg := response{Kind: "allowed", Recovery: s.recovery, RecoverySeconds: int(phonepeer.RecoveryWindow / time.Second)}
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
			if s.recovery != "" && s.returnTab.port != "" {
				s.returnTab.key = rand.Text()
				s.returnTab.until = time.Now().Add(4 * time.Hour)
				msg.TabKey = s.returnTab.key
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
			if !s.live() {
				return
			}
			if reason := link.timeoutReason(time.Now()); reason != "" {
				s.recordEnd(reason)
				return
			}
			current := s.snapshot()
			switch {
			case event.URL != "" && current.State == "starting":
				s.mu.Lock()
				s.rememberPort(event.URL)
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
					s.recordEnd("request")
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
