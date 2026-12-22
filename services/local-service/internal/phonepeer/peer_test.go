package phonepeer

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/url"
	"os"
	"os/exec"
	"testing"
	"time"
)

func TestPhoneFrameBudgets(t *testing.T) {
	for _, kind := range []string{"app-input", "app-call", "app-next", "app-more"} {
		if !appDataFrame(kind) {
			t.Errorf("data frame %q uses the control budget", kind)
		}
	}
	for _, kind := range []string{"ping", "app-task", "app-activity", "app-cancel", "send", "unknown"} {
		if appDataFrame(kind) {
			t.Errorf("command %q uses the data budget", kind)
		}
	}
}

func TestLocalPathAndInvitation(t *testing.T) {
	_, ipnet, _ := net.ParseCIDR("192.168.10.0/24")
	ipnet.IP = net.ParseIP("192.168.10.3")
	s := localSocket{network: ipnet}
	for _, addr := range []string{"127.0.0.1", "::1", "10.0.0.1", "192.168.10.3", "192.168.11.3", "8.8.8.8"} {
		if s.allowed(&net.UDPAddr{IP: net.ParseIP(addr)}) {
			t.Fatal("unexpected peer allowed")
		}
	}
	if !s.allowed(&net.UDPAddr{IP: net.ParseIP("192.168.10.4")}) {
		t.Fatal("local peer unavailable")
	}
	for _, origin := range []string{"http://example.org", "https://a@b", "https://x/path", "https://x?x", "https://x/#x"} {
		if ValidOrigin(origin) {
			t.Fatal("invalid origin accepted")
		}
	}
	i := newInvitation("https://example.org")
	a, _ := i.box("offer")
	b, _ := i.box("answer")
	data := a.Seal(nil, nil, []byte("sample"), nil)
	if _, err := b.Open(nil, nil, data, nil); err == nil {
		t.Fatal("accepted reflected message")
	}
	data[len(data)-1] ^= 1
	if _, err := a.Open(nil, nil, data, nil); err == nil {
		t.Fatal("accepted altered message")
	}
}

// The optional cross-repository browser test uses an isolated loopback site
// and passes the ephemeral URL over a pipe. No QR material enters the logs.
func TestPhoneBrowser(t *testing.T) {
	origin := os.Getenv("COVE_TEST_PHONE_SITE")
	if origin == "" {
		t.Skip("requires a local coveweb test server")
	}
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() != "127.0.0.1" || u.Scheme != "http" {
		t.Fatal("use a loopback fixture")
	}
	socket, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	input, send := io.Pipe()
	defer send.Close()
	events, output := io.Pipe()
	defer events.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	go func() {
		err := Serve(socket, origin, bufio.NewScanner(input), output)
		output.CloseWithError(err)
	}()
	decoder := json.NewDecoder(events)
	var ready Event
	if err := decoder.Decode(&ready); err != nil || ready.URL == "" {
		t.Fatal("missing invitation", err)
	}
	cmd := exec.CommandContext(ctx, "node", os.Getenv("COVE_TEST_PHONE_CLIENT"))
	cmd.Stdin = bytes.NewBufferString(ready.URL)
	cmd.Stderr = os.Stderr
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait(); events.Close() }()
	for {
		var event Event
		if err = decoder.Decode(&event); err != nil {
			break
		}
		if event.Open {
			io.WriteString(send, "{\"kind\":\"compare\",\"code\":\"126195\"}\n")
			time.Sleep(time.Second)
			io.WriteString(send, "{\"kind\":\"allowed\",\"model\":\"Sample model\",\"app\":\"Sample inbox\"}\n")
		}
		var m struct{ Kind, Body, ID string }
		if len(event.Data) == 0 {
			continue
		}
		if json.Unmarshal(event.Data, &m) != nil {
			t.Fatal("bad client message")
		}
		switch m.Kind {
		case "highlights":
			io.WriteString(send, "{\"kind\":\"highlights\",\"clips\":[{\"title\":\"Field notes\",\"passage\":\"Example excerpt\"}]}\n")
		case "send":
			if m.Body != "Example excerpt" {
				t.Fatal("unexpected message")
			}
			enc := json.NewEncoder(send)
			enc.Encode(map[string]string{"kind": "delta", "id": m.ID, "body": "Sample answer"})
			enc.Encode(map[string]string{"kind": "done", "id": m.ID, "state": "completed"})
		}
	}
	if err := <-done; err != nil {
		t.Fatal("browser flow failed", err)
	}
}
