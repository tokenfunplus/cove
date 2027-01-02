package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/http/httptrace"
	"strings"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

type desktopTestChat struct {
	chat.Chat
	started     chan struct{}
	stopped     chan struct{}
	lateSuccess bool
}

func (*desktopTestChat) LocalModels() ([]localmodels.Status, error) {
	var models []localmodels.Status
	for _, id := range []string{localmodels.ChatID, localmodels.EmbeddingID, localmodels.Gemma3ID} {
		model, err := localmodels.Lookup(id)
		if err != nil {
			return nil, err
		}
		models = append(models, localmodels.Status{Model: model, State: "installed", RuntimeReady: id != localmodels.Gemma3ID})
	}
	return models, nil
}

func (c *desktopTestChat) StreamLocalText(ctx context.Context, model, prompt string, emit func(string, bool) error) error {
	if model != localmodels.ChatID {
		return errors.New("wrong target")
	}
	if err := emit("Line\n", false); err != nil {
		return err
	}
	switch prompt {
	case "wait":
		close(c.started)
		<-ctx.Done()
		close(c.stopped)
		if c.lateSuccess {
			// Model completion can race revocation. Neither the last delta
			// nor a successful terminal event may be sent after access ends.
			_ = emit("late output", false)
			return nil
		}
		return ctx.Err()
	case "fail":
		return errors.New("private worker details")
	default:
		return emit("Replacement", true)
	}
}

func TestDesktopHTTP(t *testing.T) {
	service := &desktopTestChat{}
	server := NewServer(Config{Chat: service, Features: &Features{ModelCatalog: service, LocalText: service}, LaunchToken: "launch-token"})
	session, csrf := launchBrowserSession(t, server)
	host := httptest.NewServer(server.Handler())
	defer host.Close()
	const settings = "/api/desktop-connections"
	call := func(method, path, token, origin, body string, want int) string {
		t.Helper()
		r, err := http.NewRequest(method, host.URL+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		r.Header.Set("Content-Type", "application/json")
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		if token == session {
			r.Header.Set("X-Cove-Session-Token", token)
			if origin != "" {
				r.Header.Set("X-Cove-CSRF-Token", csrf)
			}
		} else {
			r.Header.Set("X-Cove-Desktop", "1")
			r.Header.Set("Authorization", "Bearer "+token)
		}
		res, err := host.Client().Do(r)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != want {
			t.Fatalf("%s %s returned %d, want %d", method, path, res.StatusCode, want)
		}
		data, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		return string(data)
	}
	call("POST", settings, "", host.URL, "{}", 401)
	call("POST", settings, session, "", "{}", 403)
	call("POST", settings, session, host.URL, `{"label":" "}`, 400)
	call("POST", settings, session, host.URL, `{"label":"Writer","capabilities":["library"]}`, 400)
	call("POST", settings, session, host.URL, `{"label":"Writer","capabilities":["ocr","ocr"]}`, 400)
	info := call("POST", settings, session, host.URL, `{"label":"Writer"}`, 201)
	var issue struct {
		Code       string
		Connection struct{ ID string }
	}
	if json.Unmarshal([]byte(info), &issue) != nil || issue.Connection.ID == "" {
		t.Fatal("missing connection")
	}
	prefix := "cove1." + strings.TrimPrefix(host.URL, "http://127.0.0.1:") + "."
	code, ok := strings.CutPrefix(issue.Code, prefix)
	if !ok || len(code) != 43 {
		t.Fatal("invalid listener address")
	}
	body := `{"code":"` + code + `"}`
	call("POST", desktopPrefix+"pair", "", host.URL, body, 403)
	call("POST", desktopPrefix+"pair", session, "", body, 403)
	raw := call("POST", desktopPrefix+"pair", "", "", body, 201)
	var paired struct{ Token string }
	if json.Unmarshal([]byte(raw), &paired) != nil || paired.Token == "" || strings.Contains(raw, `"confirm"`) {
		t.Fatal("legacy pairing response changed")
	}
	token := paired.Token
	call("POST", desktopPrefix+"pair", "", "", body, 401)
	call("GET", desktopPrefix+"models", code, "", "", 401)
	for _, capability := range []string{"image", "transcribe", "ocr", "search", "speech", "vision", "timing"} {
		call("POST", desktopPrefix+capability, token, "", "{}", 403)
	}
	tools := call("GET", desktopPrefix+"tools", token, "", "", 200)
	if !strings.Contains(tools, `"capabilities":[]`) || !strings.Contains(tools, `"models":[]`) {
		t.Fatal("legacy grant gained tools")
	}
	raw = call("POST", settings, session, host.URL, `{"label":"Reader","capabilities":["search"]}`, 201)
	var reader struct{ Code string }
	if json.Unmarshal([]byte(raw), &reader) != nil || !strings.HasPrefix(reader.Code, prefix) {
		t.Fatal("search pairing failed")
	}
	raw = call("POST", desktopPrefix+"pair", "", "", `{"code":"`+strings.TrimPrefix(reader.Code, prefix)+`"}`, 201)
	var scoped struct{ Token string }
	if json.Unmarshal([]byte(raw), &scoped) != nil || scoped.Token == "" {
		t.Fatal("missing search token")
	}
	tools = call("GET", desktopPrefix+"tools", scoped.Token, "", "", 200)
	if !strings.Contains(tools, `"capabilities":["search"]`) || !strings.Contains(tools, localmodels.EmbeddingID) || strings.Contains(tools, localmodels.ChatID) {
		t.Fatal("unexpected tool inventory")
	}
	call("POST", desktopPrefix+"ocr", scoped.Token, "", "{}", 403)
	call("POST", desktopPrefix+"search", scoped.Token, "", "{}", 400)
	call("DELETE", desktopPrefix+"connection", scoped.Token, "", "", 204)
	call("GET", desktopPrefix+"tools", scoped.Token, "", "", 401)
	call("GET", desktopPrefix+"models", token, "null", "", 403)
	call("GET", settings, token, "", "", 401)
	call("GET", "/api/session", token, "", "", 401)
	items := call("GET", settings, session, "", "", 200)
	if strings.Contains(items, token) || strings.Contains(items, code) || !strings.Contains(items, `"pending":false`) {
		t.Fatal("unsafe connection inventory")
	}
	raw = call("GET", desktopPrefix+"models", token, "", "", 200)
	var options struct{ Models []localChatOption }
	if json.Unmarshal([]byte(raw), &options) != nil || len(options.Models) != 1 || options.Models[0].ID != localmodels.ChatID {
		t.Fatal("model inventory not scoped")
	}
	generate := func(body string, status int) string {
		return call("POST", desktopPrefix+"generate", token, "", body, status)
	}
	generate(`{"prompt":"hello","model_id":"remote"}`, 422)
	generate(`{"prompt":"hello","model_id":"`+localmodels.Gemma3ID+`"}`, 422)
	generate(`{"prompt":"    "}`, 400)
	generate(`{"prompt":"`+strings.Repeat("a", 12001)+`"}`, 400)
	// JSON encoders can escape each non-BMP character as a surrogate pair.
	escaped := strings.Repeat(`\ud83d\ude00`, 12000)
	generate(`{"prompt":"`+escaped+`","model_id":"`+localmodels.ChatID+`"}`, 200)
	generate(`{"prompt":"`+escaped+`x","model_id":"`+localmodels.ChatID+`"}`, 400)
	generate(`{"prompt":"hello","provider_id":"cloud"}`, 400)
	output := generate(`{"prompt":"ok","model_id":"`+localmodels.ChatID+`"}`, 200)
	if !strings.Contains(output, `"reset":true`) || !strings.Contains(output, `"text":"Line\n"`) || !strings.HasSuffix(output, "{\"type\":\"done\"}\n") {
		t.Fatal("unexpected stream")
	}
	output = generate(`{"prompt":"fail","model_id":"`+localmodels.ChatID+`"}`, 200)
	if strings.Contains(output, "private") || !strings.Contains(output, "generation_failed") || strings.Contains(output, "done") {
		t.Fatal("wrong failure response")
	}
	call("DELETE", settings+"/"+issue.Connection.ID, session, host.URL, "", 204)
	call("GET", desktopPrefix+"models", token, "", "", 401)
}

func TestDesktopStreamCancellation(t *testing.T) {
	for _, mode := range []string{"disconnect", "revoke", "revoke-before-completion"} {
		t.Run(mode, func(t *testing.T) {
			service := &desktopTestChat{started: make(chan struct{}), stopped: make(chan struct{}), lateSuccess: mode == "revoke-before-completion"}
			server := NewServer(Config{Chat: service, Features: &Features{ModelCatalog: service, LocalText: service}})
			host := httptest.NewServer(server.Handler())
			defer host.Close()
			info, code, err := server.desktopAccess.Issue("Test")
			if err != nil {
				t.Fatal(err)
			}
			token, ok := server.desktopAccess.Redeem(code)
			if !ok {
				t.Fatal("pairing failed")
			}
			defer server.desktopAccess.Revoke(info.ID)
			request := func(status int) *http.Response {
				t.Helper()
				r, err := http.NewRequestWithContext(t.Context(), "POST", host.URL+desktopPrefix+"generate", strings.NewReader(`{"model_id":"`+localmodels.ChatID+`","prompt":"wait"}`))
				if err != nil {
					t.Fatal(err)
				}
				r.Header.Set("X-Cove-Desktop", "1")
				r.Header.Set("Content-Type", "application/json")
				r.Header.Set("Authorization", "Bearer "+token)
				res, err := host.Client().Do(r)
				if err != nil {
					t.Fatal(err)
				}
				if res.StatusCode != status {
					res.Body.Close()
					t.Fatalf("unexpected status %d", res.StatusCode)
				}
				return res
			}
			res := request(200)
			defer res.Body.Close()
			select {
			case <-service.started:
			case <-time.After(3 * time.Second):
				t.Fatal("request did not start")
			}
			request(409).Body.Close()
			if mode == "disconnect" {
				res.Body.Close()
			} else {
				server.desktopAccess.Revoke(info.ID)
			}
			select {
			case <-service.stopped:
			case <-time.After(3 * time.Second):
				t.Fatal("inference not canceled")
			}
			if mode != "disconnect" {
				stream := json.NewDecoder(res.Body)
				var first, last map[string]any
				if stream.Decode(&first) != nil || first["type"] != "delta" ||
					stream.Decode(&last) != nil || len(last) != 2 || last["type"] != "error" ||
					last["code"] != "disconnected" || stream.Decode(new(any)) != io.EOF {
					t.Fatal("revoked stream must end with only a sanitized disconnection event")
				}
			}
		})
	}
}

type revokingDesktopChat struct {
	desktopTestChat
	revoke func()
}

func (c *revokingDesktopChat) LocalModels() ([]localmodels.Status, error) {
	defer c.revoke()
	return c.desktopTestChat.LocalModels()
}

func TestDesktopRevokedDuringModelLookup(t *testing.T) {
	for _, tc := range []struct{ method, route, body string }{
		{"GET", "models", ""},
		{"GET", "tools", ""},
		{"POST", "generate", `{"model_id":"` + localmodels.ChatID + `","prompt":"test"}`},
		{"POST", "search", `{"model_id":"` + localmodels.EmbeddingID + `","name":"notes.txt","data_base64":"YQ==","query":"test"}`},
	} {
		t.Run(tc.route, func(t *testing.T) {
			service := &revokingDesktopChat{}
			server := NewServer(Config{Chat: service, Features: &Features{ModelCatalog: service, LocalText: service}})
			info, code, err := server.desktopAccess.Issue("Test", "search")
			if err != nil {
				t.Fatal(err)
			}
			token, ok := server.desktopAccess.Redeem(code)
			if !ok {
				t.Fatal("pairing failed")
			}
			service.revoke = func() { server.desktopAccess.Revoke(info.ID) }
			defer service.revoke()
			host := httptest.NewServer(server.Handler())
			defer host.Close()
			r, err := http.NewRequestWithContext(t.Context(), tc.method, host.URL+desktopPrefix+tc.route, strings.NewReader(tc.body))
			if err != nil {
				t.Fatal(err)
			}
			r.Header.Set("Authorization", "Bearer "+token)
			r.Header.Set("X-Cove-Desktop", "1")
			r.Header.Set("Content-Type", "application/json")
			res, err := host.Client().Do(r)
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			var result ErrorEnvelope
			if res.StatusCode != http.StatusUnauthorized || json.NewDecoder(res.Body).Decode(&result) != nil || result.Error.Code != "disconnected" {
				t.Fatalf("expected a disconnection error before starting the response, status %d", res.StatusCode)
			}
		})
	}
}

func TestDesktopRevokeDuringUpload(t *testing.T) {
	service := &desktopTestChat{}
	server := NewServer(Config{Chat: service, Features: &Features{ModelCatalog: service, LocalText: service}})
	host := httptest.NewServer(server.Handler())
	defer host.Close()
	info, code, err := server.desktopAccess.Issue("Writer")
	if err != nil {
		t.Fatal(err)
	}
	defer server.desktopAccess.Revoke(info.ID)
	token, ok := server.desktopAccess.Redeem(code)
	if !ok {
		t.Fatal("pairing failed")
	}
	// The server sends Continue when it starts reading the admitted request.
	// Leave the upload open until the service acknowledges revocation.
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{
		Got100Continue: func() { server.desktopAccess.Revoke(info.ID) },
	})
	body, writer := io.Pipe()
	defer writer.Close()
	stop := context.AfterFunc(ctx, func() { writer.Close() })
	defer stop()
	r, err := http.NewRequestWithContext(ctx, "POST", host.URL+desktopPrefix+"generate", body)
	if err != nil {
		t.Fatal(err)
	}
	r.Header.Set("Authorization", "Bearer "+token)
	r.Header.Set("X-Cove-Desktop", "1")
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Expect", "100-continue")
	res, err := host.Client().Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var result ErrorEnvelope
	if res.StatusCode != 401 || json.NewDecoder(res.Body).Decode(&result) != nil || result.Error.Code != "disconnected" {
		t.Fatalf("expected disconnection during upload, got %d", res.StatusCode)
	}
}

func TestDesktopPairConfirmation(t *testing.T) {
	service := &desktopTestChat{}
	server := NewServer(Config{Chat: service, Features: &Features{ModelCatalog: service, LocalText: service}})
	host := httptest.NewServer(server.Handler())
	defer host.Close()
	chunked := false
	call := func(method, route, token, body, confirmation string, want int) []byte {
		t.Helper()
		var payload io.Reader = strings.NewReader(body)
		if chunked && route == "confirm" {
			// A streaming client may send an empty chunked request.
			payload = io.NopCloser(payload)
		}
		r, err := http.NewRequestWithContext(t.Context(), method, host.URL+desktopPrefix+route, payload)
		if err != nil {
			t.Fatal(err)
		}
		r.Header.Set("X-Cove-Desktop", "1")
		r.Header.Set("Content-Type", "application/json")
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		if confirmation != "" {
			r.Header.Set("X-Cove-Pair-Confirmation", confirmation)
		}
		res, err := host.Client().Do(r)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != want {
			t.Fatalf("%s returned %d, want %d", route, res.StatusCode, want)
		}
		reply, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		return reply
	}
	pair := func() string {
		t.Helper()
		info, code, err := server.desktopAccess.Issue("Test", "search")
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { server.desktopAccess.Revoke(info.ID) })
		body := `{"code":"` + code + `"}`
		call("POST", "pair", "", body, "2", 400)
		raw := call("POST", "pair", "", body, "1", 201)
		var response struct {
			Token   string
			Confirm bool
		}
		if json.Unmarshal(raw, &response) != nil || response.Token == "" || !response.Confirm {
			t.Fatal("missing provisional token or confirmation flag")
		}
		call("POST", "pair", "", body, "1", 401)
		call("POST", "pair", "", body, "", 401)
		return response.Token
	}
	canceled := pair()
	call("DELETE", "connection", canceled, "", "", 204)
	call("POST", "confirm", canceled, "", "", 401)
	token := pair()
	call("POST", "confirm", "", "", "", 401)
	call("POST", "confirm", token, "{}", "", 400)
	for _, route := range []string{"models", "tools"} {
		call("GET", route, token, "", "", 401)
	}
	for _, route := range []string{"generate", "search", "ocr", "transcribe", "image", "speech", "vision", "timing"} {
		call("POST", route, token, "{}", "", 401)
	}
	call("POST", "confirm", token, "", "", 204)
	chunked = true
	call("POST", "confirm", token, "{}", "", 400)
	call("POST", "confirm", token, "", "", 204)
	call("GET", "models", token, "", "", 200)
	call("GET", "tools", token, "", "", 200)
	call("DELETE", "connection", token, "", "", 204)
	call("POST", "confirm", token, "", "", 401)
}
