package appruntime

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
	"github.com/tokenfunplus/cove/services/local-service/internal/providerconfig"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

// Keep the real grants, Chat task lifecycle and local persistence. The worker
// doubles do not read any credentials, make network calls or require a model.
type phoneTestModels struct {
	models                  []localmodels.Status
	config                  chat.SpeechConfiguration
	speechRequest           speech.Request
	speechOwner             string
	audio                   []byte
	beforeDelivery          func()
	block                   bool
	started                 chan struct{}
	cancelled               chan struct{}
	localReads, speechReads int
}

func (m *phoneTestModels) LocalModels() ([]localmodels.Status, error) {
	m.localReads++
	return m.models, nil
}
func (m *phoneTestModels) SpeechSettings(context.Context) (chat.SpeechConfiguration, error) {
	m.speechReads++
	return m.config, nil
}
func (m *phoneTestModels) StartBrowserAppSpeech(_ context.Context, copyID, owner string, req speech.Request) (speech.JobStatus, error) {
	m.speechRequest, m.speechOwner = req, copyID+"/"+owner
	return speech.JobStatus{ID: "job", ModelID: "kitten-nano-en", PlaybackRate: .9, Volume: .65}, nil
}
func (m *phoneTestModels) FinishBrowserAppSpeech(_ context.Context, copyID, owner, job string) ([]byte, error) {
	if copyID+"/"+owner != m.speechOwner || job != "job" {
		return nil, errors.New("incorrect owner")
	}
	if m.beforeDelivery != nil {
		m.beforeDelivery()
	}
	return m.audio, nil
}
func (m *phoneTestModels) Profile() provider.Profile {
	return provider.Profile{ID: localmodels.ProviderID, Name: "Fixture", Kind: provider.KindLocal, Endpoint: "http://127.0.0.1", Configured: true}
}
func (m *phoneTestModels) Metadata() []provider.ModelMetadata {
	return []provider.ModelMetadata{{ID: localmodels.ChatID}}
}
func (m *phoneTestModels) Validate(context.Context, provider.ValidateInput) (provider.ValidationResult, error) {
	panic("unexpected validation")
}
func (m *phoneTestModels) Stream(ctx context.Context, in provider.CompletionInput) (provider.CompletionStream, error) {
	if in.Profile.ID != localmodels.ProviderID || in.Profile.Model != localmodels.ChatID || len(in.Messages) != 1 || in.Messages[0].Content != "fixture" {
		return nil, errors.New("incorrect local model request")
	}
	if m.block {
		close(m.started)
		<-ctx.Done()
		close(m.cancelled)
		return nil, ctx.Err()
	}
	if m.beforeDelivery != nil {
		m.beforeDelivery()
	}
	return &phoneCompletion{}, nil
}

type phoneCompletion struct{ sent bool }

func (s *phoneCompletion) Recv(context.Context) (provider.Event, error) {
	if s.sent {
		return provider.Event{Type: provider.EventCompleted}, nil
	}
	s.sent = true
	return provider.Event{Type: provider.EventDelta, Delta: "generated", ReasoningDelta: "private"}, nil
}
func (*phoneCompletion) Close() error { return nil }

func phoneModelFixture(t *testing.T) (phoneModelAccess, *phoneTestModels, PhoneCopy, PhoneModels) {
	t.Helper()
	ctx := t.Context()
	root := t.TempDir()
	store, err := persistence.OpenBrowserApps(filepath.Join(root, "apps"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	core, err := persistence.OpenSQLite(filepath.Join(root, "core.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { core.Close() })
	tasks, err := persistence.OpenAppRuntimeTasks(core, filepath.Join(root, "tasks.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { tasks.CloseTasks() })
	model, _ := localmodels.Lookup(localmodels.ChatID)
	voice, _ := speech.Lookup("kitten-nano-en")
	host := &phoneTestModels{
		models: []localmodels.Status{{Model: model, State: "installed", RuntimeReady: true}},
		config: chat.SpeechConfiguration{Settings: speech.DefaultSettings(), Models: []chat.SpeechModel{{ID: voice.ID, Name: voice.Name, Languages: voice.Languages, Voices: voice.Voices, Installed: true, RuntimeReady: true}}},
		audio:  []byte("WAV"), started: make(chan struct{}), cancelled: make(chan struct{}),
	}
	profiles := providerconfig.NewService(core, nil, nil)
	profiles.SetLocalProvider(host)
	lifecycle := chat.NewService(tasks, profiles, host)
	t.Cleanup(func() { lifecycle.StopAppTask("", "") })
	s := New(store, tasks, lifecycle, profiles)
	pkg, err := FromFiles(map[string][]byte{
		"manifest.json": []byte(`{"format":"cove.browser-app/1","publisher":"personal","app":"notes","name":"Notes","version":"1.0.0","entry":"index.html","capabilities":["ai.generate","speech.speak"]}`),
		"index.html":    []byte("<title>Notes</title>"),
	})
	if err != nil {
		t.Fatal(err)
	}
	preview, err := s.Preview("owner", pkg)
	if err != nil {
		t.Fatal(err)
	}
	grants := []string{"ai.generate", "speech.speak"}
	app, err := s.Install(ctx, "owner", preview.ID, "", "Notes", grants, nil)
	if err != nil {
		t.Fatal(err)
	}
	roles := []persistence.BrowserModelRole{
		{ID: "guide", ProviderID: "external", ModelID: "private-target", SpeechModelID: voice.ID, VoiceID: voice.Voices[0].ID},
		{ID: "writer", ProviderID: "external", ModelID: "not-speech"},
		{ID: "inherited"},
		{ID: "local", ProviderID: localmodels.ProviderID, ModelID: model.ID},
		{ID: "different", ProviderID: localmodels.ProviderID, ModelID: localmodels.Gemma3ID},
		{ID: "other-provider", ProviderID: "external", ModelID: model.ID},
	}
	if _, err := s.Configure(app.ID, app.Revision, app.Name, true, grants, true, localmodels.ProviderID, model.ID, roles); err != nil {
		t.Fatal(err)
	}
	c := s.PhoneCopies()[0]
	a := phoneModelAccess{s, host}
	caps, available := a.inventory(ctx).snapshot(ctx, c, true, true)
	if caps.Generation != model.Name || !caps.Speech || len(available) != 1 || available[0].ID != "guide" || available[0].Voice != voice.Voices[0].Name {
		t.Fatal("incorrect model snapshot")
	}
	raw, err := json.Marshal(caps)
	if err != nil || strings.Contains(string(raw), c.ID) || strings.Contains(string(raw), model.ID) || strings.Contains(string(raw), "private-target") {
		t.Fatal("internal model identifiers escaped")
	}
	return a, host, c, caps
}

const phoneGenerate = `{"method":"ai.generate","prompt":"fixture"}`
const phoneRead = `{"method":"speech.read","text":"fixture","language":"en","role":"guide","tone":"calm","rate":0.8}`

func TestPhoneModelRoleGeneration(t *testing.T) {
	a, _, c, caps := phoneModelFixture(t)
	ctx := t.Context()
	generate := func(role string, models PhoneModels) ([]byte, error) {
		return a.run(ctx, c, models, "view", []byte(`{"method":"ai.generate","prompt":"fixture","role":"`+role+`"}`))
	}
	for _, role := range []string{"inherited", "local"} {
		if got, err := generate(role, caps); err != nil || string(got) != `"generated"` {
			t.Fatalf("compatible role %q failed: %v", role, err)
		}
	}
	for _, role := range []string{"unknown", "different", "other-provider", "guide", "writer"} {
		if got, err := generate(role, caps); !errors.Is(err, errPhoneModel) || got != nil {
			t.Fatalf("accepted unapproved role %q", role)
		}
	}
	denied := caps
	denied.Generation = ""
	if got, err := generate("local", denied); err == nil || got != nil {
		t.Fatal("speech-only grant permitted text generation")
	}
	if _, err := a.Configure(c.ID, c.Revision, "Updated", true, []string{"ai.generate"}, true, localmodels.ProviderID, localmodels.ChatID, nil); err != nil {
		t.Fatal(err)
	}
	if got, err := generate("local", caps); err == nil || got != nil {
		t.Fatal("stale copy permitted role generation")
	}
	tasks, err := a.Tasks.ListRuntimeTasks(ctx, "browser:"+c.ID)
	if err != nil || len(tasks) != 2 {
		t.Fatalf("expected only the two approved local tasks, got %d: %v", len(tasks), err)
	}
}

func TestPhoneBundleScopesGenerationRoles(t *testing.T) {
	a, _, c, caps := phoneModelFixture(t)
	roles := func(models PhoneModels) []string {
		t.Helper()
		page, err := a.PhonePage(t.Context(), c, false, models)
		if err != nil {
			t.Fatal(err)
		}
		r, err := gzip.NewReader(bytes.NewReader(page.Bundle))
		if err != nil {
			t.Fatal(err)
		}
		defer r.Close()
		var bundle phoneBundle
		if err := json.NewDecoder(r).Decode(&bundle); err != nil {
			t.Fatal(err)
		}
		return bundle.GenerationRoles
	}
	caps.Speech = false
	if got := roles(caps); !slices.Equal(got, []string{"inherited", "local"}) {
		t.Fatalf("unexpected generation roles: %v", got)
	}
	wrongCopy := caps
	wrongCopy.copy.ID = "another-copy"
	if len(roles(wrongCopy)) != 0 {
		t.Fatal("role IDs leaked across copies")
	}
	caps.Generation = ""
	if roles(caps) != nil {
		t.Fatal("role IDs exposed without text approval")
	}
}

func TestPhoneModelGenerationAndSpeech(t *testing.T) {
	a, host, c, caps := phoneModelFixture(t)
	for _, method := range []string{"ai.generate", "ai.generateLocal"} {
		result, err := a.run(t.Context(), c, caps, "view", []byte(strings.Replace(phoneGenerate, "ai.generate", method, 1)))
		if err != nil || string(result) != `"generated"` {
			t.Fatalf("%s did not return the completed text: %v", method, err)
		}
	}
	result, err := a.run(t.Context(), c, caps, "view", []byte(phoneRead))
	if err != nil || string(result) != `{"audio":"V0FW","rate":0.9,"volume":0.65}` {
		t.Fatalf("speech response: %v", err)
	}
	req := host.speechRequest
	if req.ModelID != "kitten-nano-en" || req.Language != "en" || req.AbsoluteSpeed != .8 || req.SpeedMultiplier != 0 || req.VoiceID == "" || host.speechOwner != c.ID+"/view" {
		t.Fatal("speech request did not use the approved role")
	}
	app, err := a.Store.Instance(c.ID)
	if err != nil || app.SpeechAutoplay {
		t.Fatal("session approval changed persistent autoplay")
	}
	host.audio = make([]byte, 6<<20)
	if result, err := a.run(t.Context(), c, caps, "view", []byte(phoneRead)); err == nil || result != nil {
		t.Fatal("accepted oversized encoded audio")
	}
}

func TestPhoneModelInventoryIsScopedToOneInvitation(t *testing.T) {
	a, host, c, caps := phoneModelFixture(t)
	var disabled *Service
	if len(disabled.PhoneModelsForCopies([]PhoneCopy{c})) != 0 {
		t.Fatal("offered model access without an app runtime")
	}
	ctx := t.Context()
	host.localReads, host.speechReads = 0, 0
	inventory := a.inventory(ctx)
	for range 12 {
		if got, _ := inventory.snapshot(ctx, c, true, true); got != caps {
			t.Fatal("inconsistent model inventory")
		}
	}
	if host.localReads != 1 || host.speechReads != 1 {
		t.Fatal("repeated model discovery for each copy")
	}
	host.config.Settings = speech.DefaultSettings()
	if fresh, _ := a.inventory(ctx).snapshot(ctx, c, true, true); fresh != caps || host.localReads != 2 || host.speechReads != 2 {
		t.Fatal("fresh inventory did not recheck availability with stable settings")
	}
}

func TestPhoneModelAdmissionAndRevocation(t *testing.T) {
	a, host, c, caps := phoneModelFixture(t)
	denied := func(c PhoneCopy, permissions PhoneModels, raw string) {
		t.Helper()
		if result, err := a.run(t.Context(), c, permissions, "view", []byte(raw)); err == nil || result != nil {
			t.Fatal("unapproved request returned a result")
		}
	}
	reduced := caps
	reduced.Generation = ""
	denied(c, reduced, phoneGenerate)
	reduced = caps
	reduced.Speech = false
	denied(c, reduced, phoneRead)
	denied(c, PhoneModels{Generation: caps.Generation, Speech: true}, phoneGenerate)
	denied(c, caps, strings.Replace(phoneRead, "guide", "writer", 1))
	host.models[0].RuntimeReady = false
	denied(c, caps, phoneGenerate)
	host.models[0].RuntimeReady = true
	host.beforeDelivery = func() { host.config.Settings.Volume = .75 }
	denied(c, caps, phoneRead)
	if host.speechOwner == "" {
		t.Fatal("expected the settings change after admission")
	}
	host.beforeDelivery = nil
	if _, err := a.Configure(c.ID, c.Revision, c.Name, true, []string{"ai.generate"}, true, "external", "cloud", nil); err != nil {
		t.Fatal(err)
	}
	denied(c, caps, phoneGenerate)
	denied(c, caps, phoneRead)
	current := a.PhoneCopies()[0]
	next, _ := a.inventory(t.Context()).snapshot(t.Context(), current, true, true)
	if next.Generation != "" || next.Speech {
		t.Fatal("offered an external target or revoked speech")
	}
}

func TestPhoneModelGenerationBoundToView(t *testing.T) {
	a, host, c, caps := phoneModelFixture(t)
	stale := persistence.ActiveModelTarget{ProviderID: localmodels.ProviderID, ModelID: localmodels.Gemma3ID}
	if _, err := a.RPCInLocalView(t.Context(), t.Context(), "view", c.ID, Request{Method: "ai.generateLocal", Generation: c.Generation, Revision: c.Revision, ExpectedTarget: &stale, ID: opaqueID(), Prompt: "fixture"}); err == nil || !strings.Contains(err.Error(), "model selection changed") {
		t.Fatalf("view accepted a different target: %v", err)
	}
	host.block = true
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	end := make(chan error, 1)
	go func() { _, err := a.run(ctx, c, caps, "view", []byte(phoneGenerate)); end <- err }()
	select {
	case <-host.started:
	case err := <-end:
		t.Fatalf("generation did not start: %v", err)
	case <-time.After(3 * time.Second):
		t.Fatal("generation did not start")
	}
	cancel()
	select {
	case <-host.cancelled:
	case <-time.After(3 * time.Second):
		t.Fatal("closed phone view retained its worker")
	}
	if err := <-end; err == nil {
		t.Fatal("cancelled generation returned success")
	}
}

func TestPhoneModelStrictInput(t *testing.T) {
	for _, raw := range []string{
		`{"method":"ai.generate","prompt":"x","model":"other"}`,
		`{"method":"ai.generate","prompt":"x","role":"local","provider":"other"}`,
		`{"method":"ai.generate","prompt":"x","role":"local","destination":"other"}`,
		`{"method":"ai.generate","prompt":"x","role":"local","role":"other"}`,
		`{"method":"ai.generate","prompt":"x","Role":"local"}`,
		`{"method":"ai.generate","prompt":"x","role":null}`,
		`{"method":"ai.generate","prompt":"x","role":""}`,
		`{"method":"ai.generate","prompt":"x","role":"bad role"}`,
		`{"method":"ai.generateLocal","prompt":"x","role":"local"}`,
		`{"method":"ai.generate","prompt":"x","prompt":"y"}`,
		`{"method":"ai.generateLocal","Prompt":"x"}`,
		`{"method":"speech.read","text":"x","rate":null}`,
		`{"method":"speech.read","text":"x","autoplay":true}`,
		`{"method":"speech.read","text":"x","tone":"loud"}`,
		`{"method":"speech.read","text":"x","rate":4}`,
		`{"method":"speech.read","text":"x","language":"other"}`,
		`{"method":"speech.stop"}`,
		phoneRead + phoneGenerate,
		strings.Replace(phoneGenerate, "fixture", strings.Repeat("p", (32<<10)+1), 1),
		strings.Replace(phoneRead, "fixture", strings.Repeat("a", 2401), 1),
	} {
		if _, err := parsePhoneModelCall([]byte(raw)); err == nil {
			t.Error("accepted unsupported phone model input")
		}
	}
}
