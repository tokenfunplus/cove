package appruntime

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

// PhoneModels is an invitation snapshot. The Launcher can narrow each
// permission. Only the display label and availability leave the Mac.
type PhoneModels struct {
	Vision                    string `json:"vision,omitempty"`
	OCR                       string `json:"ocr,omitempty"`
	Transcription             string `json:"transcription,omitempty"`
	visionID, transcriptionID string
	Generation                string `json:"generation,omitempty"`
	Speech                    bool   `json:"speech,omitempty"`
	copy                      PhoneCopy
	target                    persistence.ActiveModelTarget
	speechDigest              [32]byte
}

type PhoneSpeechRole struct {
	ID        string   `json:"id"`
	Model     string   `json:"model"`
	Voice     string   `json:"voice"`
	Languages []string `json:"languages"`
}

var errPhoneModel = errors.New("the local model is unavailable or the app's permission has changed")

type phoneModelHost interface {
	LocalModels() ([]localmodels.Status, error)
	SpeechSettings(context.Context) (chat.SpeechConfiguration, error)
	StartBrowserAppSpeech(context.Context, string, string, speech.Request) (speech.JobStatus, error)
	FinishBrowserAppSpeech(context.Context, string, string, string) ([]byte, error)
}

type phoneModelAccess struct {
	*Service
	host phoneModelHost
}

// PhoneModelsForCopies uses one local inventory per invitation. Each copy is
// already versioned. A concurrent change invalidates it at grant admission.
func (s *Service) PhoneModelsForCopies(copies []PhoneCopy) map[string]PhoneModels {
	if s == nil || s.Chat == nil || s.Store == nil || len(copies) == 0 {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	inventory := (phoneModelAccess{s, s.Chat}).inventory(ctx)
	out := make(map[string]PhoneModels, len(copies))
	for _, c := range copies {
		if ctx.Err() != nil {
			break
		}
		caps, _ := inventory.snapshot(ctx, c, true, true)
		inventory.inputs(c, &caps)
		out[c.ID] = caps
	}
	return out
}

func (s *Service) PhoneSpeechRoles(c PhoneCopy) []PhoneSpeechRole {
	if s == nil || s.Chat == nil || s.Store == nil {
		return nil
	}
	access := phoneModelAccess{s, s.Chat}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_, roles := access.inventory(ctx).snapshot(ctx, c, false, true)
	return roles
}

// Roles are aliases for the one approved local target. Leave provider
// identities, other models and unapproved roles on the Mac.
func (s *Service) phoneGenerationRoles(ctx context.Context, c PhoneCopy, target persistence.ActiveModelTarget) []string {
	if target.ProviderID != localmodels.ProviderID || !localmodels.IsChatModel(target.ModelID) {
		return nil
	}
	app, err := s.Check(c.ID, c.Generation, "ai.generate")
	if err != nil || app.Revision != c.Revision || app.ReleaseID != c.Release || app.PendingUpgrade {
		return nil
	}
	current, err := s.modelTarget(ctx, app, "")
	if err != nil || current != target {
		return nil
	}
	var ids []string
	for _, role := range app.ModelRoles {
		if (role.ProviderID == "" && role.ModelID == "") ||
			(role.ProviderID == target.ProviderID && role.ModelID == target.ModelID) {
			ids = append(ids, role.ID)
		}
	}
	return ids
}

type phoneModelInventory struct {
	*Service
	local  func() ([]localmodels.Status, error)
	active func() (persistence.ActiveModelTarget, error)
	voices func() (map[string]chat.SpeechModel, [32]byte)
}

// Lazy lookups keep SQL-only apps independent of the local model services.
// Admission and delivery must each obtain a fresh inventory.
func (a phoneModelAccess) inventory(ctx context.Context) phoneModelInventory {
	return phoneModelInventory{
		Service: a.Service,
		local:   sync.OnceValues(a.host.LocalModels),
		active: sync.OnceValues(func() (persistence.ActiveModelTarget, error) {
			return a.Chat.FirstActiveModel(ctx)
		}),
		voices: sync.OnceValues(func() (map[string]chat.SpeechModel, [32]byte) {
			config, err := a.host.SpeechSettings(ctx)
			if err != nil {
				return nil, [32]byte{}
			}
			ready := make(map[string]chat.SpeechModel)
			for _, model := range config.Models {
				if model.Installed && model.RuntimeReady && speech.IsModel(model.ID) {
					ready[model.ID] = model
				}
			}
			raw, err := json.Marshal(config)
			if err != nil {
				return nil, [32]byte{}
			}
			return ready, sha256.Sum256(raw)
		}),
	}
}

// No provider resolution or remote catalogs, even for a cloud-enabled copy.
func (a phoneModelInventory) snapshot(ctx context.Context, c PhoneCopy, text, read bool) (PhoneModels, []PhoneSpeechRole) {
	app, err := a.Check(c.ID, c.Generation, "")
	if err != nil || app.PendingUpgrade || app.Revision != c.Revision || app.ReleaseID != c.Release || ctx.Err() != nil {
		return PhoneModels{}, nil
	}
	caps := PhoneModels{copy: c}
	allowed := func(name string) bool { return HasCapability(app.Manifest, name) && slices.Contains(app.Grants, name) }
	if text && allowed("ai.generate") && a.Providers != nil && a.Tasks != nil {
		var target persistence.ActiveModelTarget
		if app.ProviderID == "" && app.ModelID == "" {
			target, err = a.active()
		} else {
			target, err = a.modelTarget(ctx, app, "")
		}
		if err == nil && target.ProviderID == localmodels.ProviderID && localmodels.IsChatModel(target.ModelID) {
			if models, err := a.local(); err == nil {
				for _, model := range models {
					if model.ID == target.ModelID && model.State == "installed" && model.RuntimeReady {
						caps.Generation, caps.target = model.Name, target
						break
					}
				}
			}
		}
	}
	if !read || !allowed("speech.speak") {
		return caps, nil
	}
	ready, digest := a.voices()
	if len(ready) == 0 {
		return caps, nil
	}
	caps.Speech = true
	caps.speechDigest = digest
	var roles []PhoneSpeechRole
	for _, role := range app.ModelRoles {
		model, ok := ready[role.SpeechModelID]
		if !ok {
			continue
		}
		out := PhoneSpeechRole{ID: role.ID, Model: model.Name, Languages: slices.Clone(model.Languages)}
		if role.VoiceID != "" {
			i := slices.IndexFunc(model.Voices, func(v speech.Voice) bool { return role.VoiceID == v.ID })
			if i < 0 {
				continue
			}
			voice := model.Voices[i]
			out.Voice = voice.Name
			if slices.ContainsFunc(model.Voices, func(v speech.Voice) bool { return voice.Language != v.Language }) {
				out.Languages = []string{voice.Language}
			}
		}
		roles = append(roles, out)
	}
	return caps, roles
}

type phoneModelCall struct {
	Method   string  `json:"method"`
	Prompt   string  `json:"prompt"`
	Text     string  `json:"text"`
	Language string  `json:"language"`
	Role     string  `json:"role"`
	Tone     string  `json:"tone"`
	Rate     float64 `json:"rate"`
}

func parsePhoneModelCall(raw []byte) (phoneModelCall, error) {
	call := phoneModelCall{Rate: 1}
	if len(raw) > 200<<10 || !utf8.Valid(raw) || decodeStrict(raw, &call) != nil {
		return phoneModelCall{}, errPhoneModel
	}
	// Restrict each operation to its own flat set of scalar fields. Also
	// reject nulls, duplicates and case aliases accepted by encoding/json.
	fields := []string{"method", "prompt"}
	switch call.Method {
	case "ai.generate", "ai.generateLocal":
		if strings.TrimSpace(call.Prompt) == "" || len(call.Prompt) > 32<<10 || strings.ContainsRune(call.Prompt, 0) {
			return phoneModelCall{}, errPhoneModel
		}
		if call.Method == "ai.generate" && identifier.MatchString(call.Role) {
			fields = append(fields, "role")
		}
	case "speech.read":
		fields = []string{"method", "text", "language", "role", "tone", "rate"}
		if strings.TrimSpace(call.Text) == "" || strings.ContainsRune(call.Text, 0) || utf8.RuneCountInString(call.Text) > 2400 ||
			call.Rate < .5 || call.Rate > 2 || (call.Tone != "" && call.Tone != "calm") ||
			!slices.Contains([]string{"", "en", "zh", "ja"}, call.Language) ||
			(call.Role != "" && !identifier.MatchString(call.Role)) {
			return phoneModelCall{}, errPhoneModel
		}
	default:
		return phoneModelCall{}, errPhoneModel
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	if token, err := d.Token(); err != nil || token != json.Delim('{') {
		return phoneModelCall{}, errPhoneModel
	}
	for d.More() {
		key, err := d.Token()
		name, ok := key.(string)
		if err != nil || !ok {
			return phoneModelCall{}, errPhoneModel
		}
		i := slices.Index(fields, name)
		if i < 0 {
			return phoneModelCall{}, errPhoneModel
		}
		fields = slices.Delete(fields, i, i+1)
		if v, err := d.Token(); err != nil || v == nil {
			return phoneModelCall{}, errPhoneModel
		}
	}
	return call, nil
}

// PhoneModelRPC never accepts a target, provider destination, task ID or
// persistent autoplay instruction from the phone. The view owns cancellation.
func (s *Service) PhoneModelRPC(ctx context.Context, c PhoneCopy, caps PhoneModels, owner string, raw []byte) ([]byte, error) {
	if s == nil || s.Store == nil || s.Chat == nil {
		return nil, errPhoneModel
	}
	return (phoneModelAccess{s, s.Chat}).run(ctx, c, caps, owner, raw)
}

func (a phoneModelAccess) run(ctx context.Context, c PhoneCopy, caps PhoneModels, owner string, raw []byte) ([]byte, error) {
	if c.ID == "" || caps.copy != c || owner == "" {
		return nil, errPhoneModel
	}
	call, err := parsePhoneModelCall(raw)
	if err != nil {
		return nil, err
	}
	read := call.Method == "speech.read"
	if (read && !caps.Speech) || (!read && caps.Generation == "") {
		return nil, errPhoneModel
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	approved := func() bool {
		current, _ := a.inventory(ctx).snapshot(ctx, c, !read, read)
		if read {
			return current.Speech && current.speechDigest == caps.speechDigest
		}
		return current.Generation == caps.Generation && current.target == caps.target
	}
	a.Store.Changes.Lock()
	if !approved() {
		a.Store.Changes.Unlock()
		return nil, errPhoneModel
	}
	var job speech.JobStatus
	if read {
		job, err = a.startSpeech(ctx, c, owner, call)
	}
	a.Store.Changes.Unlock()
	if err != nil {
		return nil, errPhoneModel
	}
	var result []byte
	if read {
		var audio []byte
		audio, err = a.host.FinishBrowserAppSpeech(ctx, c.ID, owner, job.ID)
		if err != nil || len(audio) == 0 || base64.StdEncoding.EncodedLen(len(audio)) > 8<<20 {
			return nil, errPhoneModel
		}
		result, err = json.Marshal(struct {
			Audio  []byte  `json:"audio"`
			Rate   float64 `json:"rate"`
			Volume float64 `json:"volume"`
		}{audio, job.PlaybackRate, job.Volume})
	} else {
		result, err = a.generatePhoneText(ctx, c, owner, caps.target, call)
	}
	if err != nil || len(result) > 8<<20 {
		return nil, errPhoneModel
	}
	a.Store.Changes.Lock()
	defer a.Store.Changes.Unlock()
	if !approved() || ctx.Err() != nil {
		return nil, errPhoneModel
	}
	return result, nil
}

func (a phoneModelAccess) startSpeech(ctx context.Context, c PhoneCopy, owner string, call phoneModelCall) (speech.JobStatus, error) {
	req := speech.Request{Text: call.Text, Language: call.Language, SpeedMultiplier: call.Rate}
	if call.Tone == "calm" {
		req.AbsoluteSpeed, req.SpeedMultiplier = call.Rate, 0
	}
	if call.Role != "" {
		app, err := a.ReviewedHostApp(c.ID, c.Generation, c.Revision, "speech.read")
		if err != nil {
			return speech.JobStatus{}, err
		}
		role, err := app.ModelRole(call.Role)
		if err != nil || !speech.IsModel(role.SpeechModelID) {
			return speech.JobStatus{}, errPhoneModel
		}
		req.ModelID, req.VoiceID = role.SpeechModelID, role.VoiceID
	} else if call.Language == "" {
		req.ModelID = speech.JapaneseModelID
	}
	return a.host.StartBrowserAppSpeech(ctx, c.ID, owner, req)
}

func (a phoneModelAccess) generatePhoneText(ctx context.Context, c PhoneCopy, owner string, target persistence.ActiveModelTarget, call phoneModelCall) ([]byte, error) {
	id := opaqueID()
	// The local view resolves the role against this copy again at admission.
	// ExpectedTarget also binds explicit role overrides to the invitation.
	value, err := a.RPCInLocalView(ctx, ctx, owner, c.ID, Request{
		Method: "ai.generateLocal", ID: id, Prompt: call.Prompt, Role: call.Role, ExpectedTarget: &target,
		Generation: c.Generation, Revision: c.Revision,
	})
	task, ok := value.(persistence.AppTask)
	if err != nil || !ok || task.ID != id {
		return nil, errPhoneModel
	}
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for task.State == "running" {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-ticker.C:
			task, ok, err = a.Chat.ReadAppTask(ctx, "browser:"+c.ID, id)
			if err != nil || !ok || task.ID != id {
				return nil, errPhoneModel
			}
		}
	}
	if task.State != "completed" || task.PendingSave {
		return nil, errPhoneModel
	}
	return json.Marshal(task.Result)
}
