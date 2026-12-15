package phone

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
)

func TestModelSelectionIsPerCopyAndSeparateFromAllowAll(t *testing.T) {
	s := notesFixture(t)
	s.status.Apps[0].PhoneModels = appruntime.PhoneModels{Generation: "Local", Speech: true}
	s.status.Apps[1].Speech = true
	a, b := s.copies[0].ID, s.copies[1].ID
	for _, bad := range []Control{
		{Apps: []string{a}, SpeechApps: []string{b}},
		{Apps: []string{a, b}, GenerationApps: []string{b}},
		{Apps: []string{a}, GenerationApps: []string{a, a}},
		{Apps: []string{b}, SpeechApps: []string{"*"}},
		{Model: "Local", SpeechApps: []string{a}},
	} {
		if validSelection(s.status.Apps, bad) {
			t.Fatal("invalid model selection accepted")
		}
	}
	c := connection{session: s, out: io.Discard}
	var all response
	if !c.grantApps(Control{Apps: []string{a, b, s.copies[2].ID}}, &all) {
		t.Fatal("allow all failed")
	}
	for _, app := range all.Apps {
		if app.Generation || app.Speech {
			t.Fatal("Allow All included model access")
		}
	}
	var approved response
	if !c.grantApps(Control{Apps: []string{a, b}, GenerationApps: []string{a}, SpeechApps: []string{b}}, &approved) {
		t.Fatal("approval failed")
	}
	if !approved.Apps[0].Generation || approved.Apps[0].Speech || approved.Apps[1].Generation || !approved.Apps[1].Speech {
		t.Fatal("crossed copy permissions")
	}
}

func TestViewTasksUseIndependentWindowsAndIgnoreStaleResults(t *testing.T) {
	s := notesFixture(t)
	var out bytes.Buffer
	c := connection{session: s, out: &out}
	var approval response
	if !c.grantApps(Control{Apps: []string{s.copies[0].ID}}, &approval) {
		t.Fatal("grant failed")
	}
	handle, id := approval.Apps[0].ID, uuid.NewString()
	data := bytes.Repeat([]byte{23}, appChunk*appWindow+7)
	c.view = &appView{handle: handle, id: id, seq: 7, verified: true, media: map[string][]byte{"track.mp3": data}, tasks: map[int]*appTask{}}
	command := func(kind string, seq int, body string) error {
		return c.appCommand(request{Kind: kind, Seq: seq, Body: body, App: handle, ID: id})
	}
	if command("app-task", 1, `{"method":"media.load","name":"track.mp3"}`) != nil || c.view.seq != 7 || len(c.view.tasks[1].out) != 7 {
		t.Fatal("window or SQL sequence mismatch")
	}
	if command("app-more", 1, "") != nil || len(c.view.tasks) > 0 {
		t.Fatal("media transfer did not finish")
	}
	var got []byte
	decoder := json.NewDecoder(&out)
	for i := 0; i <= appWindow; i++ {
		var msg response
		if err := decoder.Decode(&msg); err != nil || msg.Kind != "app-result" || msg.More != (i < appWindow) || msg.ID != id || msg.Seq != 1 {
			t.Fatal("unexpected chunk")
		}
		part, err := base64.StdEncoding.DecodeString(msg.Body)
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, part...)
	}
	if !bytes.Equal(got, data) {
		t.Fatal("media data changed")
	}
	for i, body := range []string{`{"method":"media.load","name":"../unknown.mp3"}`, `{"method":"ai.generate","prompt":"hello"}`, `{"method":"speech.read","text":"hello"}`, strings.Repeat("x", 12289)} {
		if command("app-task", i+2, body) == nil {
			t.Fatal("unapproved task")
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	task := &appTask{kind: "text", seq: 1, cancel: cancel}
	c.view.tasks[1] = task
	if command("app-close", 0, "") != nil || ctx.Err() == nil {
		t.Fatal("view left work running")
	}
	c.view = &appView{handle: handle, id: uuid.NewString(), tasks: map[int]*appTask{1: {seq: 1}}}
	if c.finishAppTask(taskResult{task: task, data: []byte("late")}) != nil || out.Len() != 0 {
		t.Fatal("delivered a stale result")
	}
}
