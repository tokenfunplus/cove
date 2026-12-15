package phone

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type request struct {
	Kind string `json:"kind"`
	ID   string `json:"id,omitempty"`
	Body string `json:"body,omitempty"`
	App  string `json:"app,omitempty"`
	Seq  int    `json:"seq,omitempty"`
	More bool   `json:"more,omitempty"`
}
type response struct {
	Kind  string      `json:"kind"`
	ID    string      `json:"id,omitempty"`
	Body  string      `json:"body,omitempty"`
	Reset bool        `json:"reset,omitempty"`
	Model string      `json:"model,omitempty"`
	App   string      `json:"app,omitempty"`
	Code  string      `json:"code,omitempty"`
	Seq   int         `json:"seq,omitempty"`
	More  bool        `json:"more,omitempty"`
	Apps  []appChoice `json:"apps,omitempty"`
	State string      `json:"state,omitempty"`
}
type turn struct {
	batch  string
	digest [32]byte
}

// One actor serializes commands and events for exactly one channel.
type connection struct {
	*session
	out          io.Writer
	grants       map[string]appGrant
	taskResults  chan taskResult
	workers      sync.WaitGroup
	view         *appView
	model        string
	thread       *chat.PhoneThread
	turns        map[string]turn
	running      string
	refused      string
	stream       <-chan chat.GenerationEvent
	check        <-chan time.Time
	active, seen time.Time
}

func (c *connection) timedOut(now time.Time) bool {
	return !c.active.IsZero() && (now.Sub(c.active) >= 15*time.Minute || now.Sub(c.seen) >= 35*time.Second)
}

func (c *connection) write(msg response) {
	if c.ctx.Err() != nil {
		return
	}
	b, err := json.Marshal(msg)
	if err != nil || len(b) > 16384 {
		c.cancel()
		return
	}
	if _, err = c.out.Write(append(b, '\n')); err != nil {
		c.cancel()
	}
}

func (c *connection) close() {
	c.cancel()
	c.closeView()
	// Keep the stores alive until cancelled speech and model requests finish
	// cleaning up, including requests from a previously replaced view.
	defer c.workers.Wait()
	if c.thread != nil {
		if c.running != "" {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			_, _ = c.chat.CancelGenerationBatch(ctx, c.turns[c.running].batch)
		}
		c.thread.Close()
	}
}

func (c *connection) command(data []byte) error {
	var m request
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if len(data) > 16384 || !utf8.Valid(data) || decoder.Decode(&m) != nil || decoder.Decode(new(any)) != io.EOF {
		return errInvalid
	}
	c.seen = time.Now()
	switch m.Kind {
	case "disconnect":
		return errInvalid
	case "ping":
		c.write(response{Kind: "pong"})
		return nil
	case "app-open", "app-call", "app-next", "app-close", "app-task", "app-more", "app-cancel":
		return c.appCommand(m)
	case "send", "status", "stop":
		if c.model == "" || len(m.ID) != 32 {
			return errInvalid
		}
		if _, err := hex.DecodeString(m.ID); err != nil {
			return errInvalid
		}
	default:
		return errInvalid
	}
	if m.Kind == "send" {
		c.active = time.Now()
		body := strings.TrimSpace(m.Body)
		if body == "" || len(m.Body) > 8192 {
			return errInvalid
		}
		digest := sha256.Sum256([]byte(m.Body))
		if old, ok := c.turns[m.ID]; ok {
			if old.digest != digest {
				return errInvalid
			}
			return c.statusOf(m.ID)
		}
		if c.running != "" || len(c.turns) >= 128 {
			return errInvalid
		}
		var err error
		if c.thread == nil {
			c.thread, err = c.chat.OpenPhoneThread(c.ctx, c.model, c.cancel)
		}
		var started chat.GenerationBatchStart
		if err == nil {
			started, err = c.thread.Send(c.ctx, m.ID, body)
		}
		if err != nil {
			c.refused = m.ID
			c.sendRefusal(m.ID)
			return nil
		}
		if !c.thread.Owns(started.Batch) {
			return errInvalid
		}
		c.running = m.ID
		c.refused = ""
		c.turns[m.ID] = turn{started.Batch.ID, digest}
		c.mu.Lock()
		c.status.Conversation = c.thread.ID()
		c.mu.Unlock()
		c.stream, err = c.chat.SubscribeGenerationBatch(c.ctx, started.Batch.ID, "")
		if err != nil {
			c.check = time.After(300 * time.Millisecond)
		}
		c.write(response{Kind: "accepted", ID: m.ID})
		return nil
	}
	if _, ok := c.turns[m.ID]; !ok {
		// Stop and reconnect can race the refusal of the one pending send.
		// No batch exists to stop and the original message must not be sent again.
		if m.ID == c.refused {
			c.sendRefusal(m.ID)
			return nil
		}
		return errInvalid
	}
	if m.Kind == "stop" && c.running == m.ID {
		c.active = time.Now()
		if _, err := c.chat.CancelGenerationBatch(c.ctx, c.turns[m.ID].batch); err != nil {
			return err
		}
	}
	return c.statusOf(m.ID)
}

func (c *connection) sendRefusal(id string) {
	c.write(response{Kind: "error", ID: id, Body: "Could not start. Check that your Mac is idle and the model is installed."})
}

func (c *connection) delta(event chat.GenerationEvent) {
	if event.Type == chat.EventDelta && event.BatchID == c.turns[c.running].batch {
		c.chunks(c.running, event.Delta, event.Reset)
	}
}

// Reconcile a slow subscriber or resumed tab against Chat's saved answer.
func (c *connection) statusOf(id string) error {
	b, err := c.chat.GetGenerationBatch(c.ctx, c.turns[id].batch)
	if err != nil || !c.thread.Owns(b) {
		return errInvalid
	}
	switch b.State {
	case persistence.GenerationBatchPending, persistence.GenerationBatchStreaming:
		if c.stream == nil {
			c.check = time.After(400 * time.Millisecond)
		}
		c.write(response{Kind: "accepted", ID: id})
		return nil
	case persistence.GenerationBatchCompleted:
		if b.SelectedAnswer == nil {
			return errInvalid
		}
		view, err := c.chat.ReadConversation(c.ctx, c.thread.ID())
		if err != nil {
			return err
		}
		var answer string
		for _, msg := range view.Messages {
			if msg.ID == b.SelectedAnswer.AssistantMessageID {
				answer = msg.Body
				break
			}
		}
		if answer == "" {
			return errInvalid
		}
		c.chunks(id, answer, true)
	}
	c.write(response{Kind: "done", ID: id, State: string(b.State)})
	if id == c.running {
		c.running = ""
		c.check = nil
		c.stream = nil
	}
	return nil
}
func (c *connection) settle() {
	if c.running != "" && c.statusOf(c.running) != nil {
		c.cancel()
	}
}

func (c *connection) chunks(id, text string, reset bool) {
	for len(text) > 0 && c.ctx.Err() == nil {
		n := min(len(text), 2048)
		for n < len(text) && !utf8.RuneStart(text[n]) {
			n--
		}
		c.write(response{Kind: "delta", ID: id, Body: text[:n], Reset: reset})
		text = text[n:]
		reset = false
	}
}
