package phone

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"time"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
)

// Independent jobs keep audio transfers and slow local inference off the SQL
// queue. Only the session actor writes to the channel or mutates a view.
type appTask struct {
	method, prompt string
	input          []byte
	uploading      bool
	deadline       time.Time
	kind           string
	seq            int
	cancel         context.CancelFunc
	out            []byte
}

type taskResult struct {
	task *appTask
	data []byte
	err  error
}

func (c *connection) closeView() {
	if c.view == nil {
		return
	}
	if c.view.transfer != nil {
		_, _ = c.view.transfer.Finish(0)
	}
	for _, task := range c.view.tasks {
		task.cancel()
	}
	c.view = nil
}

func (c *connection) taskCommand(m request, grant appGrant) error {
	v := c.view
	if m.Seq < 1 || (m.More && m.Kind != "app-input") {
		return errInvalid
	}
	switch m.Kind {
	case "app-input":
		task := v.tasks[m.Seq]
		if len(m.Body) > base64.StdEncoding.EncodedLen(appChunk) {
			return errInvalid
		}
		part, err := base64.StdEncoding.Strict().DecodeString(m.Body)
		if err != nil || len(part) == 0 || len(part) > appChunk || (m.More && len(part) != appChunk) {
			return errInvalid
		}
		// Ordered chunks can precede the cancellation queued during recovery.
		if v.expiredInput == m.Seq {
			if !m.More {
				v.expiredInput = 0
			}
			return nil
		}
		if task == nil || !task.uploading {
			return errInvalid
		}
		if !time.Now().Before(task.deadline) {
			task.cancel()
			task.input = nil
			delete(v.tasks, m.Seq)
			if m.More {
				v.expiredInput = m.Seq
			}
			c.write(response{Kind: "app-task-error", App: v.handle, ID: v.id, Seq: m.Seq})
			return nil
		}
		if len(task.input)+len(part) > appruntime.MaxPhoneInput {
			return errInvalid
		}
		task.input = append(task.input, part...)
		if !m.More {
			task.uploading = false
			data := task.input
			task.input = nil
			c.runTask(task, grant, data)
		}
		return nil
	case "app-cancel":
		// A final window may have crossed a stop in flight.
		if m.Body != "" || m.Seq > v.lastTask {
			return errInvalid
		}
		if v.expiredInput == m.Seq {
			v.expiredInput = 0
		}
		if task := v.tasks[m.Seq]; task != nil {
			task.cancel()
			delete(v.tasks, m.Seq)
		}
		return nil
	case "app-more":
		task := v.tasks[m.Seq]
		if m.Body != "" || task == nil || len(task.out) == 0 {
			return errInvalid
		}
		c.sendAppResult(task)
		return nil
	}
	if m.Seq != v.lastTask+1 || len(m.Body) > 12<<10 {
		return errInvalid
	}
	v.lastTask = m.Seq
	var op struct {
		Method string `json:"method"`
		Name   string `json:"name"`
		Prompt string `json:"prompt"`
	}
	if json.Unmarshal([]byte(m.Body), &op) != nil {
		return errInvalid
	}
	task := &appTask{seq: m.Seq, cancel: func() {}}
	switch op.Method {
	case "images.recognize", "images.extractText", "speech.transcribe":
		if !grant.models.AllowsInput(op.Method) || !v.verified {
			return errInvalid
		}
		if len(op.Prompt) > 4000 || (op.Method != "images.recognize" && op.Prompt != "") {
			return errInvalid
		}
		task.kind = "input"
		task.method, task.prompt = op.Method, op.Prompt
		task.uploading = true
		task.deadline = time.Now().Add(45 * time.Second)
	case "media.load":
		task.kind = "media"
		task.out = v.media[op.Name]
		if len(task.out) == 0 {
			return errInvalid
		}
	case "ai.generate", "ai.generateLocal":
		if grant.models.Generation == "" {
			return errInvalid
		}
		task.kind = "text"
	case "speech.read":
		if !grant.models.Speech {
			return errInvalid
		}
		task.kind = "speech"
	default:
		return errInvalid
	}
	for _, running := range v.tasks {
		if running.kind == task.kind {
			return errInvalid
		}
	}
	v.tasks[m.Seq] = task
	if task.kind == "media" {
		c.sendAppResult(task)
		return nil
	}
	if !task.uploading {
		c.runTask(task, grant, []byte(m.Body))
	}
	return nil
}

func (c *connection) runTask(task *appTask, grant appGrant, payload []byte) {
	if c.taskResults == nil {
		c.taskResults = make(chan taskResult)
	}
	results := c.taskResults
	ctx, cancel := context.WithTimeout(c.ctx, 150*time.Second)
	task.cancel = cancel
	c.workers.Go(func() {
		defer cancel()
		var data []byte
		var err error
		if task.kind == "input" {
			data, err = c.apps.PhoneInputRPC(ctx, grant.copy, grant.models, task.method, task.prompt, payload)
		} else {
			data, err = c.apps.PhoneModelRPC(ctx, grant.copy, grant.models, "phone-"+uuid.NewString(), payload)
		}
		// A timed-out job must still complete its pending phone request.
		select {
		case results <- taskResult{task, data, err}:
		case <-c.ctx.Done():
		}
	})
}

func (c *connection) finishAppTask(result taskResult) error {
	v, task := c.view, result.task
	if v == nil || v.tasks[task.seq] != task {
		return nil
	}
	if !c.apps.PhoneCopyValid(c.grants[v.handle].copy) {
		return errInvalid
	}
	if result.err != nil || len(result.data) == 0 || len(result.data) > 8<<20 {
		delete(v.tasks, task.seq)
		c.write(response{Kind: "app-task-error", App: v.handle, ID: v.id, Seq: task.seq})
		return nil
	}
	task.out = result.data
	c.sendAppResult(task)
	return nil
}

func (c *connection) sendAppResult(task *appTask) {
	task.out = c.window("app-result", task.seq, task.out)
	if len(task.out) == 0 {
		delete(c.view.tasks, task.seq)
	}
}
