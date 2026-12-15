package phone

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
)

type appChoice struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	View   string `json:"view"`
	Attach bool   `json:"attach,omitempty"`
}

// A grant is the intersection of the invitation snapshot and the explicit
// selection. Never look up an instance by an ID supplied by the browser.
func (c *connection) grantApps(ids []string, msg *response) bool {
	c.grants = make(map[string]appruntime.PhoneCopy, len(ids))
	selected := make(map[string]bool, len(ids))
	for _, id := range ids {
		selected[id] = true
	}
	for _, copy := range c.copies {
		if selected[copy.ID] {
			id := uuid.NewString()
			c.grants[id] = copy
			msg.Apps = append(msg.Apps, appChoice{id, copy.Name, "interactive", c.model != "" && copy.CanAttach})
		}
	}
	return len(c.grants) == len(ids) && c.grantsValid()
}

func (c *connection) grantsValid() bool {
	for _, copy := range c.grants {
		if !c.apps.PhoneCopyValid(copy) {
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
	handle, id string
	seq        int
	in, out    []byte
	verified   bool
}

func (c *connection) appCommand(m request) error {
	copy, ok := c.grants[m.App]
	if !ok || !c.apps.PhoneCopyValid(copy) || len(m.ID) != 36 || uuid.Validate(m.ID) != nil {
		return errInvalid
	}
	c.active = time.Now()
	v := c.view
	if m.Kind == "app-open" {
		// A lost connection may have swallowed the close for the previous view.
		// A different view identity replaces its buffer and schema state.
		if (v != nil && v.id == m.ID) || m.Seq != 0 || m.Body != "" || m.More {
			return errInvalid
		}
		v = &appView{handle: m.App, id: m.ID}
		c.view = v
		data, err := c.apps.PhoneBundle(c.ctx, copy)
		if err != nil {
			c.write(response{Kind: "app-failed", App: m.App, ID: m.ID, Body: "Could not open this Mini App on your Mac."})
			return nil
		}
		v.out = data
	} else {
		if v == nil || v.handle != m.App || v.id != m.ID {
			return errInvalid
		}
		switch m.Kind {
		case "app-close":
			c.view = nil
			return nil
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
				result, err = c.apps.PhoneRPC(c.ctx, copy, v.in)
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
	for i := 0; i < appWindow && len(v.out) > 0; i++ {
		n := min(appChunk, len(v.out))
		body := base64.StdEncoding.EncodeToString(v.out[:n])
		v.out = v.out[n:]
		c.write(response{Kind: "app-data", ID: v.id, App: v.handle, Seq: v.seq, Body: body, More: len(v.out) > 0})
	}
	if len(v.out) == 0 {
		v.out = nil
	}
	return nil
}
