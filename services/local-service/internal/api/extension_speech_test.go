package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

type extensionSpeechFixture struct {
	chat.Chat
	local, cloud int
	onCloud      func(context.Context) error
}

func (*extensionSpeechFixture) BrowserSpeechOptions(context.Context) (speech.BrowserOptions, error) {
	return speech.BrowserOptions{Selected: "fish-audio", Providers: []speech.BrowserProvider{{
		ID: "fish-audio", Name: "Fish Audio", Model: "s3-pro", Voice: "panel", Speed: 1, Revision: "active",
	}}}, nil
}

func (f *extensionSpeechFixture) ReadBrowserCloud(ctx context.Context, scope, text string, choice speech.BrowserChoice) ([]byte, float64, error) {
	f.cloud++
	if choice.Revision != "active" {
		return nil, 0, speech.ErrBrowserSpeechChanged
	}
	if scope != "paired" || text != "sample" || !choice.Confirmed || choice.Provider != "fish-audio" ||
		choice.Voice != "panel" || choice.Model != "s3-pro" || choice.Speed != 1 {
		return nil, 0, errors.New("private provider response")
	}
	if f.onCloud != nil {
		return nil, 0, f.onCloud(ctx)
	}
	return []byte("audio"), 1, nil
}

func (f *extensionSpeechFixture) ReadBrowserText(_ context.Context, _, _ string) ([]byte, error) {
	f.local++
	return []byte("local"), nil
}

func TestChromeSpeechGrant(t *testing.T) {
	fixture := &extensionSpeechFixture{}
	server := NewServer(Config{Chat: fixture, Features: &Features{Reader: fixture}})
	code, err := server.extensionAccess.IssueCode()
	if err != nil {
		t.Fatal(err)
	}
	token, err := server.extensionAccess.Redeem(code, func() (string, error) { return "paired", nil })
	if err != nil {
		t.Fatal(err)
	}
	handler := server.extensionHandler()
	request := func(origin, method, path, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, extensionPrefix+path, strings.NewReader(body))
		req.Header.Set("Origin", origin)
		req.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		return w
	}
	call := func(origin, method, path, body string, want int) string {
		t.Helper()
		w := request(origin, method, path, body)
		if w.Code != want {
			t.Fatalf("%s returned %d, want %d", path, w.Code, want)
		}
		if w.Code == http.StatusOK && path != "speech" && w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("Speech responses must not enter the browser cache.")
		}
		return w.Body.String()
	}

	const cloud = `{"text":"sample","provider":"fish-audio","model":"s3-pro","voice":"panel","speed":1,"revision":"active","confirmed":true}`
	call("https://example.org", "GET", "speech/options", "", http.StatusForbidden)
	call("https://example.org", "POST", "speech/cloud", cloud, http.StatusForbidden)
	result := call(storeExtensionOrigin, "GET", "speech/options", "", http.StatusOK)
	var options speech.BrowserOptions
	if json.Unmarshal([]byte(result), &options) != nil || options.Selected != "fish-audio" || len(options.Providers) != 1 {
		t.Fatal("The paired panel did not receive its speech options.")
	}
	for _, body := range []string{
		`{"text":"sample"}`, strings.Replace(cloud, "true", "false", 1),
		strings.Replace(cloud, "active", "", 1), strings.Replace(cloud, "fish-audio", "", 1),
		strings.Replace(cloud, "}", `,"apiKey":"fixture"}`, 1),
		strings.Replace(cloud, "}", `,"automatic":true}`, 1),
		cloud + "{}", cloud + strings.Repeat(" ", 32<<10),
	} {
		call(extensionOrigin, "POST", "speech/cloud", body, http.StatusBadRequest)
	}
	call(extensionOrigin, "POST", "speech", cloud, http.StatusOK)
	if fixture.local != 1 || fixture.cloud != 0 {
		t.Fatal("The legacy route or a missing approval started cloud speech.")
	}
	result = call(extensionOrigin, "POST", "speech/cloud", cloud, http.StatusOK)
	var audio struct {
		WAV          []byte
		PlaybackRate float64
	}
	if json.Unmarshal([]byte(result), &audio) != nil || string(audio.WAV) != "audio" || audio.PlaybackRate != 1 {
		t.Fatal("Expected the authorized WAV and its local playback rate.")
	}
	result = call(extensionOrigin, "POST", "speech/cloud", strings.Replace(cloud, "active", "old", 1), http.StatusConflict)
	if !strings.Contains(result, "speech_changed") {
		t.Fatal("The panel must be able to discard stale choices.")
	}
	result = call(extensionOrigin, "POST", "speech/cloud", strings.Replace(cloud, "sample", "other", 1), http.StatusUnprocessableEntity)
	if strings.Contains(result, "private") || !strings.Contains(result, "speech_unavailable") {
		t.Fatal("Provider diagnostics must stay out of the browser response.")
	}
	t.Run("revoke during cloud reading", func(t *testing.T) {
		limit, cancel := context.WithTimeout(t.Context(), 5*time.Second)
		defer cancel()
		started := make(chan struct{})
		done := make(chan int, 1)
		var cloudErr error
		fixture.onCloud = func(ctx context.Context) error {
			if err := ctx.Err(); err != nil {
				return err
			}
			close(started)
			select {
			case <-ctx.Done():
				cloudErr = ctx.Err()
				return cloudErr
			case <-limit.Done():
				return limit.Err()
			}
		}
		go func() {
			done <- request(storeExtensionOrigin, "POST", "speech/cloud", cloud).Code
		}()
		select {
		case <-started:
		case status := <-done:
			t.Fatalf("Cloud reading finished before revocation with HTTP %d.", status)
		case <-limit.Done():
			t.Fatal("The cloud reading did not start.")
		}
		if err := server.extensionAccess.Revoke(); err != nil {
			t.Fatal(err)
		}
		select {
		case status := <-done:
			if !errors.Is(cloudErr, context.Canceled) || status == http.StatusOK {
				t.Fatalf("Revoked cloud reading returned HTTP %d with context error %v.", status, cloudErr)
			}
		case <-limit.Done():
			t.Fatal("Revoking the grant did not stop the cloud reading.")
		}
		fixture.onCloud = nil
		if status := request(extensionOrigin, "GET", "speech/options", "").Code; status != http.StatusUnauthorized {
			t.Fatalf("Speech options after revocation returned HTTP %d.", status)
		}
		if status := request(storeExtensionOrigin, "POST", "speech/cloud", cloud).Code; status != http.StatusUnauthorized {
			t.Fatalf("Cloud reading after revocation returned HTTP %d.", status)
		}
	})
}
