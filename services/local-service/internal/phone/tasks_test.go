package phone

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
)

func TestModelSelectionRequiresExplicitPerCopyGrants(t *testing.T) {
	s := notesFixture(t)
	s.status.Apps[0].PhoneModels = appruntime.PhoneModels{Generation: "Local", Speech: true, Vision: "Vision", OCR: "OCR", Transcription: "Whisper"}
	s.status.Apps[1].Speech = true
	a, b := s.copies[0].ID, s.copies[1].ID
	for _, bad := range []Control{
		{Apps: []string{a}, SpeechApps: []string{b}},
		{Apps: []string{a, b}, GenerationApps: []string{b}},
		{Apps: []string{a}, GenerationApps: []string{a, a}},
		{Apps: []string{b}, SpeechApps: []string{"*"}},
		{Apps: []string{a}, VisionApps: []string{b}},
		{Apps: []string{a, b}, OCRApps: []string{b}},
		{Apps: []string{a}, TranscriptionApps: []string{a, a}},
		{Model: "Local", SpeechApps: []string{a}},
	} {
		if validSelection(s.status.Apps, bad) {
			t.Fatal("invalid model selection accepted")
		}
	}
	c := connection{session: s, out: io.Discard}
	var all response
	if !c.grantApps(Control{Apps: []string{a, b, s.copies[2].ID}}, &all) {
		t.Fatal("selecting all copies failed")
	}
	for _, app := range all.Apps {
		if app.Generation || app.Speech || app.Vision || app.OCR || app.Transcription {
			t.Fatal("copy IDs alone granted model access")
		}
	}
	var approved response
	if !c.grantApps(Control{Apps: []string{a, b}, GenerationApps: []string{a}, SpeechApps: []string{b}, VisionApps: []string{a}, OCRApps: []string{a}, TranscriptionApps: []string{a}}, &approved) {
		t.Fatal("approval failed")
	}
	if !approved.Apps[0].Vision || !approved.Apps[0].OCR || !approved.Apps[0].Transcription || approved.Apps[1].Vision || !approved.Apps[0].Generation || approved.Apps[0].Speech || approved.Apps[1].Generation || !approved.Apps[1].Speech {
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

func TestPhoneInputRequiresVerifiedViewAndBoundedActiveUpload(t *testing.T) {
	c := connection{session: notesFixture(t), out: io.Discard, view: &appView{tasks: map[int]*appTask{}}}
	g := appGrant{models: appruntime.PhoneModels{OCR: "OCR"}}
	header := request{Kind: "app-task", Seq: 1, Body: `{"method":"images.extractText"}`}
	if c.taskCommand(header, g) != errInvalid {
		t.Fatal("unverified view started upload")
	}
	c.view.verified = true
	header.Seq++
	if c.taskCommand(header, appGrant{}) != errInvalid {
		t.Fatal("unapproved upload")
	}
	header.Seq++
	if err := c.taskCommand(header, g); err != nil {
		t.Fatal(err)
	}
	chunk := request{Kind: "app-input", Seq: header.Seq, More: true, Body: "AA=="}
	if c.taskCommand(chunk, g) != errInvalid {
		t.Fatal("short non-final chunk")
	}
	chunk.Body = base64.StdEncoding.EncodeToString(make([]byte, appChunk))
	if err := c.taskCommand(chunk, g); err != nil {
		t.Fatal(err)
	}
	task := c.view.tasks[header.Seq]
	if len(task.input) != appChunk {
		t.Fatal("missing input")
	}
	header.Seq++
	if c.taskCommand(header, g) != errInvalid {
		t.Fatal("second concurrent input")
	}
	task.input = make([]byte, appruntime.MaxPhoneInput-appChunk+1)
	if c.taskCommand(chunk, g) != errInvalid {
		t.Fatal("oversized input")
	}
	task.input = nil
	task.deadline = time.Now().Add(-time.Second)
	if c.taskCommand(chunk, g) != nil || len(c.view.tasks) != 0 || len(task.input) != 0 {
		t.Fatal("expired upload should retire without closing the session")
	}
	if c.taskCommand(chunk, g) != nil {
		t.Fatal("queued chunk interrupted recovery")
	}
	if err := c.taskCommand(request{Kind: "app-cancel", Seq: chunk.Seq}, g); err != nil {
		t.Fatal(err)
	}
	if len(c.view.tasks) != 0 || c.taskCommand(chunk, g) != errInvalid {
		t.Fatal("cancelled upload accepted data")
	}
}
