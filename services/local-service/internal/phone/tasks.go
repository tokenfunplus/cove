package phone

import (
	"context"
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

// Independent jobs keep audio transfers and slow local inference off the SQL
// queue. Only the session actor writes to the channel or mutates a view.
type appTask struct {
	kind   string
	seq    int
	cancel context.CancelFunc
	out    []byte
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
	for _, task := range c.view.tasks {
		task.cancel()
	}
	c.view = nil
}

func (c *connection) taskCommand(m request, grant appGrant) error {
	v := c.view
	if m.Seq < 1 || m.More {
		return errInvalid
	}
	switch m.Kind {
	case "app-cancel":
		// A final window may have crossed a stop in flight.
		if m.Body != "" || m.Seq > v.lastTask {
			return errInvalid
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
	}
	if json.Unmarshal([]byte(m.Body), &op) != nil {
		return errInvalid
	}
	task := &appTask{seq: m.Seq, cancel: func() {}}
	switch op.Method {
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
	if c.taskResults == nil {
		c.taskResults = make(chan taskResult)
	}
	results := c.taskResults
	ctx, cancel := context.WithTimeout(c.ctx, 150*time.Second)
	task.cancel = cancel
	c.workers.Go(func() {
		defer cancel()
		data, err := c.apps.PhoneModelRPC(ctx, grant.copy, grant.models, "phone-"+uuid.NewString(), []byte(m.Body))
		// A timed-out job must still complete its pending phone request.
		select {
		case results <- taskResult{task, data, err}:
		case <-c.ctx.Done():
		}
	})
	return nil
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
