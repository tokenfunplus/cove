package api

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

type faultyGrantFile struct {
	persistence.ExtensionGrantFile
	blocked       bool
	onSaveFailure func()
}

func (f *faultyGrantFile) Save(data []byte) error {
	if f.onSaveFailure != nil {
		f.onSaveFailure()
		return errors.New("save unavailable")
	}
	return f.ExtensionGrantFile.Save(data)
}

func (f *faultyGrantFile) Clear(revoked []byte) error {
	if f.blocked {
		if err := f.Save(revoked); err != nil {
			return err
		}
		return errors.New("removal unavailable")
	}
	return f.ExtensionGrantFile.Clear(revoked)
}

func TestChromeDisconnectCanRetryAfterRestart(t *testing.T) {
	storage := &faultyGrantFile{ExtensionGrantFile: persistence.ExtensionGrantFile{Root: t.TempDir()}}
	config := Config{ExtensionPort: 47123, ExtensionGrants: storage}
	server := NewServer(config)
	code, err := server.extensionAccess.IssueCode()
	if err != nil {
		t.Fatal(err)
	}
	token, err := server.extensionAccess.Pair(code, true, func() (string, error) { return "chrome", nil })
	if err != nil {
		t.Fatal(err)
	}
	handler := server.extensionHandler()
	check := func(method, path, auth, body string, want int) {
		t.Helper()
		req := httptest.NewRequest(method, extensionPrefix+path, strings.NewReader(body))
		req.Header.Set("Origin", extensionOrigin)
		req.Header.Set("Authorization", auth)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s returned %d, want %d", method, path, w.Code, want)
		}
	}
	bearer := "Bearer " + token
	const challenge = `{"nonce":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="}`
	check("DELETE", "connection", token, "", http.StatusUnauthorized)
	check("DELETE", "connection?thread=desktop", bearer, "", http.StatusNotFound)
	storage.blocked = true
	check("DELETE", "connection", bearer, "", http.StatusInternalServerError)
	check("GET", "status", bearer, "", http.StatusUnauthorized)
	check("POST", "resume", "", challenge, http.StatusOK)
	handler = NewServer(config).extensionHandler()
	check("POST", "resume", "", challenge, http.StatusOK)
	check("POST", "threads", bearer, "{}", http.StatusUnauthorized)
	check("DELETE", "connection", "Bearer unrelated", "", http.StatusUnauthorized)
	storage.blocked = false
	check("DELETE", "connection", bearer, "", http.StatusNoContent)
	check("POST", "resume", "", challenge, http.StatusUnauthorized)
	check("DELETE", "connection", bearer, "", http.StatusUnauthorized)
}
