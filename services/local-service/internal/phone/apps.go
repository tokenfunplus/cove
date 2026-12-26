package phone

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
)

type appChoice struct {
	StepsShortcut   bool `json:"stepsShortcut,omitempty"`
	Health          bool `json:"health,omitempty"`
	Camera          bool `json:"camera,omitempty"`
	CameraLooks     bool `json:"cameraLooks,omitempty"`
	CameraReference bool `json:"cameraReference,omitempty"`
	PhotoExport     bool `json:"photoExport,omitempty"`
	PhotoStore      bool `json:"photoStore,omitempty"`
	Edit            bool `json:"edit"`
	Protocol        int  `json:"protocol,omitempty"`
	ImageInput      bool `json:"imageInput,omitempty"`
	Vision          bool `json:"vision,omitempty"`
	OCR             bool `json:"ocr,omitempty"`
	Transcription   bool `json:"transcription,omitempty"`

	ID         string `json:"id"`
	Name       string `json:"name"`
	View       string `json:"view"`
	Attach     bool   `json:"attach,omitempty"`
	Media      bool   `json:"media,omitempty"`
	Generation bool   `json:"generation,omitempty"`
	Speech     bool   `json:"speech,omitempty"`
}

type appGrant struct {
	health, edit, allowDelete bool
	copy                      appruntime.PhoneCopy
	models                    appruntime.PhoneModels
}

// A grant is the intersection of the invitation snapshot and the explicit
// selection. Never look up an instance by an ID supplied by the browser.
func (c *connection) grantApps(approval Control, msg *response) bool {
	choices := c.snapshot().Apps
	if !validSelection(choices, approval) {
		return false
	}
	c.grants = make(map[string]appGrant, len(approval.Apps))
	selected := make(map[string]appruntime.PhoneModels, len(approval.Apps))
	for _, choice := range choices {
		if !slices.Contains(approval.Apps, choice.ID) {
			continue
		}
		caps := choice.PhoneModels
		if !slices.Contains(approval.GenerationApps, choice.ID) {
			caps.Generation = ""
		}
		if !slices.Contains(approval.SpeechApps, choice.ID) {
			caps.Speech = false
		}
		if !slices.Contains(approval.VisionApps, choice.ID) {
			caps.Vision = ""
		}
		if !slices.Contains(approval.OCRApps, choice.ID) {
			caps.OCR = ""
		}
		if !slices.Contains(approval.TranscriptionApps, choice.ID) {
			caps.Transcription = ""
		}
		selected[choice.ID] = caps
	}
	for _, copy := range c.copies {
		if models, ok := selected[copy.ID]; ok {
			id := uuid.NewString()
			edit := slices.Contains(approval.EditApps, copy.ID)
			allowDelete := edit && slices.Contains(approval.DeleteApps, copy.ID)
			health := copy.CanReceive && slices.Contains(approval.HealthApps, copy.ID)
			// Only the trusted phone page uses this grant. No camera RPC reaches the Mac.
			camera := copy.CanCapture && slices.Contains(approval.CameraApps, copy.ID)
			c.grants[id] = appGrant{health: health, edit: edit, allowDelete: allowDelete, copy: copy, models: models}
			msg.Apps = append(msg.Apps, appChoice{Protocol: 2, Health: health, StepsShortcut: health && stepsDigest != "", ID: id, Name: copy.Name, View: "interactive", Attach: c.model != "" && copy.CanAttach,
				CameraLooks: camera, CameraReference: camera, PhotoExport: copy.CanExport, PhotoStore: true,
				Camera: camera, Edit: edit,
				Vision: models.Vision != "", ImageInput: models.Vision != "", OCR: models.OCR != "", Transcription: models.Transcription != "", Media: true, Generation: models.Generation != "", Speech: models.Speech})
		}
	}
	return len(c.grants) == len(approval.Apps) && c.grantsValid()
}

func (c *connection) grantsValid() bool {
	for _, grant := range c.grants {
		if !c.apps.PhoneCopyValid(grant.copy) {
			return false
		}
	}
	return true
}

func (c *connection) writeApproval(msg response) {
	// Names can contain up to two 120-character components. Limit the worst
	// case JSON expansion of each frame even for non-ASCII names.
	for len(msg.Apps) > 8 {
		c.write(response{Kind: "app-list", Apps: msg.Apps[:8]})
		msg.Apps = msg.Apps[8:]
	}
	c.write(msg)
}

const (
	appChunk  = 11264
	appWindow = 8
	callLimit = 512 << 10
)

// Views are serialized. The client acknowledges one window of bytes at a
// time and never retries a write. Sequence zero carries the package.
type appView struct {
	transfer     *appruntime.PhoneTransfer
	handle, id   string
	seq          int
	in, out      []byte
	verified     bool
	media        map[string][]byte
	tasks        map[int]*appTask
	lastTask     int
	expiredInput int
}

func (c *connection) appCommand(m request) error {
	grant, ok := c.grants[m.App]
	copy := grant.copy
	if !ok || !c.apps.PhoneCopyValid(copy) || len(m.ID) != 36 || uuid.Validate(m.ID) != nil {
		return errInvalid
	}
	v := c.view
	if m.Kind == "app-open" {
		// A lost connection may have swallowed the close for the previous view.
		// A different view identity replaces its buffer and schema state.
		if (v != nil && v.id == m.ID) || m.Seq != 0 || (m.Body != "" && m.Body != "media-v1") || m.More {
			return errInvalid
		}
		c.active = time.Now()
		c.closeView()
		v = &appView{handle: m.App, id: m.ID, tasks: make(map[int]*appTask)}
		c.view = v
		page, err := c.apps.PhonePage(c.ctx, copy, m.Body == "media-v1", grant.models)
		if err != nil {
			c.write(response{Kind: "app-failed", App: m.App, ID: m.ID, Body: "Could not open this Mini App on your Mac."})
			return nil
		}
		v.out, v.media = page.Bundle, page.Media
	} else {
		if v == nil || v.handle != m.App || v.id != m.ID {
			return errInvalid
		}
		switch m.Kind {
		case "app-activity":
			// Only user input in the active document renews the idle lease.
			// SQL polling and result acknowledgements are transport activity.
			if m.Seq != 0 || m.Body != "" || m.More {
				return errInvalid
			}
			c.active = time.Now()
			return nil
		case "app-abort":
			// The ordered channel can retire a partial call, never a committed one.
			if m.Seq != v.seq+1 || len(v.in) == 0 || m.More || m.Body != "" {
				return errInvalid
			}
			v.in = nil
			v.seq = m.Seq
			return nil
		case "app-close":
			c.closeView()
			return nil
		case "app-task", "app-input", "app-cancel", "app-more":
			return c.taskCommand(m, grant)
		case "app-next":
			if m.Seq != v.seq || len(v.out) == 0 || m.Body != "" || m.More {
				return errInvalid
			}
		case "app-call":
			if m.Seq != v.seq+1 || len(v.out) != 0 || m.Body == "" {
				return errInvalid
			}
			chunk, err := base64.StdEncoding.Strict().DecodeString(m.Body)
			if err != nil || len(chunk) > appChunk || len(v.in)+len(chunk) > callLimit {
				return errInvalid
			}
			v.in = append(v.in, chunk...)
			if m.More {
				return nil
			}
			v.seq = m.Seq
			var op struct {
				Method string `json:"method"`
			}
			if json.Unmarshal(v.in, &op) != nil {
				return errInvalid
			}
			if !v.verified && op.Method != "sql.migrate" {
				err = appruntime.ErrPhoneSchema
			} else {
				var result any
				switch op.Method {
				case "health.stepsShortcut":
					if !grant.health || stepsDigest == "" {
						return errInvalid
					}
					result, err = stepsShortcut()
				case "health.start", "health.startPaired", "health.status", "health.finish":
					if !grant.health {
						return errInvalid
					}
					var in struct {
						Receipt uint64 `json:"receipt"`
					}
					if json.Unmarshal(v.in, &in) != nil {
						return errInvalid
					}
					result, err = c.transfer(grant, op.Method, in.Receipt)
				default:
					// Model grants pin the exact invitation copy. Apply the channel's
					// record permissions only to the database request.
					copy.Edit, copy.Delete = grant.edit, grant.allowDelete
					copy.PhotoSession = v.id
					result, err = c.apps.PhoneRPC(c.ctx, copy, v.in)
				}
				if err == nil {
					if op.Method == "sql.migrate" {
						v.verified = true
					}
					v.out, err = json.Marshal(result)
				}
			}
			v.in = nil
			if err != nil {
				text := "The Mac could not complete this request. Check the app before trying again."
				if op.Method == "health.start" || op.Method == "health.startPaired" {
					text = "Cannot start. Check Mac Wi-Fi and close any other transfer."
				} else if op.Method == "health.finish" || op.Method == "health.status" {
					text = "Transfer expired or changed. Start again to review the latest data."
				}
				if errors.Is(err, appruntime.ErrPhoneSchema) {
					text = "Open this Mini App once on your Mac, then reopen it on your phone."
				}
				c.write(response{Kind: "app-failed", App: m.App, ID: m.ID, Seq: m.Seq, Body: text})
				return nil
			}
		}
	}
	if !c.apps.PhoneCopyValid(copy) {
		return errInvalid
	}
	v.out = c.window("app-data", v.seq, v.out)
	return nil
}

func (c *connection) window(kind string, seq int, data []byte) []byte {
	for i := 0; i < appWindow && len(data) > 0; i++ {
		n := min(appChunk, len(data))
		body := base64.StdEncoding.EncodeToString(data[:n])
		data = data[n:]
		c.write(response{Kind: kind, ID: c.view.id, App: c.view.handle, Seq: seq, Body: body, More: len(data) > 0})
	}
	if len(data) == 0 {
		return nil
	}
	return data
}

func (c *connection) transfer(grant appGrant, method string, receipt uint64) (any, error) {
	v := c.view
	if method == "health.start" || method == "health.startPaired" {
		if v.transfer != nil {
			if _, err := v.transfer.Status(); err == nil {
				return nil, errInvalid
			}
		}
		transfer, pairing, err := c.apps.StartPhoneTransfer(grant.copy, method == "health.startPaired")
		v.transfer = transfer
		return pairing, err
	}
	if v.transfer == nil {
		return nil, errInvalid
	}
	if method == "health.status" {
		return v.transfer.Status()
	}
	t := v.transfer
	v.transfer = nil
	return t.Finish(receipt)
}
