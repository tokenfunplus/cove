package phone

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"io"
	"net"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/phonepeer"
)

const notesSchema = "CREATE TABLE notes(body TEXT)"

func notesFixture(t *testing.T) *session {
	t.Helper()
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	svc := appruntime.New(store, nil, nil, nil)
	noise := make([]byte, 160<<10)
	_, _ = rand.Read(noise)
	pkg, err := appruntime.FromFiles(map[string][]byte{
		"manifest.json": []byte(`{"format":"cove.browser-app/1","publisher":"test","app":"notes","name":"Notes","version":"1.0.0","entry":"index.html"}`),
		"index.html":    []byte(`<!doctype html><html><head><link rel="stylesheet" href="style.css"><script src="/cove-sdk.js"></script><script type="module" src="app.js"></script></head><body><input id="note"><button id="save">Save</button><output id="saved"></output></body></html>`),
		"style.css":     []byte("input {color: green}"),
		"large.png":     noise,
		"values.js":     []byte(`export const schema = "` + notesSchema + `";`),
		"app.js": []byte(`import {schema} from "./values.js";
			await cove.ready;
			await cove.sql.migrate([[{sql:schema}]]);
			const note = document.querySelector("#note");
			note.value = (await cove.sql.query("SELECT body FROM notes"))[0].body;
			document.querySelector("#save").onclick = async () => {
				await cove.sql.execute("UPDATE notes SET body=?", [note.value]);
				document.querySelector("#saved").textContent = note.value;
			};`),
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"First", "Second", "Private"} {
		preview, err := svc.Preview("owner", pkg)
		if err != nil {
			t.Fatal(err)
		}
		row, err := svc.Install(t.Context(), "owner", preview.ID, "", name+" notes", nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		_, err = svc.RPC(t.Context(), "owner", row.ID, appruntime.Request{Generation: row.Generation, Method: "sql.migrate", Steps: [][]persistence.AppSQLStatement{{{SQL: notesSchema}}}})
		if err != nil {
			t.Fatal(err)
		}
		_, err = svc.RPC(t.Context(), "owner", row.ID, appruntime.Request{Generation: row.Generation, Method: "sql.execute", Statement: persistence.AppSQLStatement{SQL: "INSERT INTO notes VALUES(?)", Params: []any{name + " saved"}}})
		if err != nil {
			t.Fatal(err)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	s := &session{ctx: ctx, cancel: cancel, apps: svc, copies: svc.PhoneCopies(), approve: make(chan Control, 1), done: make(chan struct{}), lease: time.Now().Add(time.Minute),
		status: Status{State: "starting", Attempt: "test", Expires: time.Now().Add(time.Minute).Unix()}}
	for _, copy := range s.copies {
		s.status.Apps = append(s.status.Apps, Choice{ID: copy.ID, Name: copy.Name})
	}
	if len(s.copies) != 3 {
		t.Fatal("expected three copies")
	}
	return s
}

func TestPhoneAppApprovalAndSessionIsolation(t *testing.T) {
	s := notesFixture(t)
	first, private, second := s.copies[0], s.copies[1], s.copies[2]
	s.status.State = "compare"
	s.status.Code = "123456"
	manager := Manager{current: s}
	control := Control{Action: "approve", Attempt: s.status.Attempt, Code: s.status.Code}
	for _, bad := range [][]string{nil, {""}, {"*"}, {first.ID, first.ID}, {first.ID, "unknown"}} {
		control.Apps = bad
		if manager.Control(control).State != "compare" {
			t.Fatal("unexpected approval")
		}
	}
	control.Apps = []string{first.ID, second.ID}
	if manager.Control(control).State != "approving" {
		t.Fatal("could not approve apps without chat")
	}
	control.Apps[0] = private.ID
	var grant response
	c := connection{session: s, out: io.Discard}
	if !c.grantApps(<-s.approve, &grant) || len(grant.Apps) != 2 {
		t.Fatal("selection lost")
	}
	for _, a := range grant.Apps {
		if a.ID == first.ID || a.ID == second.ID || strings.Contains(a.Name, "Private") {
			t.Fatal("leaked copy")
		}
	}
	id := uuid.NewString()
	for _, bad := range []string{private.ID, second.ID, uuid.NewString(), ""} {
		if c.appCommand(request{Kind: "app-open", App: bad, ID: id}) == nil {
			t.Fatal("ungranted identifier accepted")
		}
	}
	req := request{Kind: "app-open", App: grant.Apps[0].ID, ID: id}
	if err := c.appCommand(req); err != nil || len(c.view.out) == 0 {
		t.Fatal("large app transfer did not wait", err)
	}
	req.Kind = "app-next"
	req.App = grant.Apps[1].ID
	if c.appCommand(req) == nil {
		t.Fatal("confused instance handles")
	}
	req.App = grant.Apps[0].ID
	for len(c.view.out) > 0 {
		if err := c.appCommand(req); err != nil {
			t.Fatal(err)
		}
	}
	write := request{Kind: "app-call", App: req.App, ID: id, Seq: 1, Body: base64.StdEncoding.EncodeToString([]byte(`{"method":"sql.execute","statement":{"sql":"DELETE FROM notes"}}`))}
	var buf bytes.Buffer
	c.out = &buf
	if c.appCommand(write) != nil || !strings.Contains(buf.String(), "app-failed") {
		t.Fatal("write before verification")
	}
	if c.appCommand(write) == nil {
		t.Fatal("sequence replay")
	}
	req.Kind = "app-close"
	if c.appCommand(req) != nil || c.view != nil {
		t.Fatal("view not closed")
	}
	write.Seq++
	if c.appCommand(write) == nil {
		t.Fatal("accepted a closed view")
	}
	if _, err := s.apps.Configure(first.ID, first.Revision, first.Name, false, nil, false, "", "", nil); err != nil {
		t.Fatal(err)
	}
	if c.grantsValid() || c.grantApps(Control{Apps: []string{first.ID}}, &response{}) {
		t.Fatal("retained stale grant")
	}
}

// This optional cross-repository test drives the same transport and session
// actor as the Launcher with an isolated site and temporary instance storage.
func TestPhoneBrowserInteractive(t *testing.T) {
	origin, client := os.Getenv("COVE_TEST_PHONE_SITE"), os.Getenv("COVE_TEST_PHONE_APPS")
	if origin == "" || client == "" {
		t.Skip("requires local phone site and browser fixture")
	}
	if u, err := url.Parse(origin); err != nil || u.Hostname() != "127.0.0.1" || u.Scheme != "http" {
		t.Fatal("use loopback fixture")
	}
	s := notesFixture(t)
	socket, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer socket.Close()
	input, send := io.Pipe()
	defer send.Close()
	reader, out := io.Pipe()
	defer reader.Close()
	events := make(chan phonepeer.Event, 16)
	go func() { out.CloseWithError(phonepeer.Serve(socket, origin, bufio.NewScanner(input), out)) }()
	go readEvents(s.ctx, reader, events, s.cancel)
	go func() { defer close(s.done); s.handle(send, events) }()
	defer func() { s.cancel(); send.Close(); <-s.done }()
	await := func(state string) Status {
		deadline := time.After(20 * time.Second)
		for {
			if status := s.snapshot(); status.State == state {
				return status
			}
			select {
			case <-s.done:
				t.Fatal("session closed during", state)
			case <-deadline:
				t.Fatal("timeout waiting for", state)
			case <-time.After(10 * time.Millisecond):
			}
		}
	}
	pair := await("scan")
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "node", client)
	cmd.Stdin = strings.NewReader(pair.URL)
	cmd.Stderr = os.Stderr
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	compare := await("compare")
	manager := Manager{current: s}
	manager.Control(Control{Action: "approve", Attempt: compare.Attempt, Code: compare.Code, Apps: []string{s.copies[0].ID, s.copies[2].ID}})
	if cmd.Wait() != nil {
		t.Fatal("interactive browser failed")
	}
	for i, want := range []string{"Edited on phone", "Private saved", "Second saved"} {
		row := s.copies[i]
		value, err := s.apps.RPC(t.Context(), "owner", row.ID, appruntime.Request{Method: "sql.query", Generation: row.Generation, Statement: persistence.AppSQLStatement{SQL: "SELECT body FROM notes"}})
		b, _ := json.Marshal(value)
		if err != nil || !bytes.Contains(b, []byte(want)) {
			t.Fatal("unexpected desktop state", i)
		}
	}
}
