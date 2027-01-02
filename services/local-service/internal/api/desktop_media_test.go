package api

import (
	"context"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
)

type desktopMediaChat struct {
	chat.Chat
	calls                   int
	model, language, prompt string
	file                    documents.Input
	fail                    error
	beforeReturn            func()
	removed                 string
	inventoryErr            error
}

func (c *desktopMediaChat) LocalModels() ([]localmodels.Status, error) {
	if c.inventoryErr != nil {
		return nil, c.inventoryErr
	}
	var inventory []localmodels.Status
	for _, id := range []string{
		localmodels.OCRModelID, localmodels.WhisperSmallID, localmodels.SDTurboID,
		localmodels.BackgroundModelID, localmodels.PixelPartyXLID, "whisper-tiny",
	} {
		model, err := localmodels.Lookup(id)
		if err != nil {
			return nil, err
		}
		status := localmodels.Status{Model: model, State: "installed", RuntimeReady: id != localmodels.PixelPartyXLID}
		if id == "whisper-tiny" || id == c.removed {
			status.State = "not_installed"
		}
		inventory = append(inventory, status)
	}
	return inventory, nil
}

func (c *desktopMediaChat) ProcessLocalFile(_ context.Context, model string, input documents.Input, language string) (localmodels.Processed, error) {
	c.calls++
	c.file, c.model, c.language = input, model, language
	if c.beforeReturn != nil {
		c.beforeReturn()
	}
	return localmodels.Processed{Text: "Recognized", Pages: []string{"excluded"}}, c.fail
}

func (c *desktopMediaChat) GenerateLocalImage(_ context.Context, model, prompt string) ([]byte, error) {
	c.calls++
	c.model, c.prompt = model, prompt
	if c.beforeReturn != nil {
		c.beforeReturn()
	}
	return []byte("PNG"), c.fail
}

func TestDesktopMedia(t *testing.T) {
	const ocr = `{"model_id":"pp-ocrv6-small","name":"Receipt.PNG","data_base64":"YWJj"}`
	const speech = `{"model_id":"whisper-small-int8","name":"Meeting.m4a","data_base64":"YWJj","language":"en"}`
	const image = `{"model_id":"sd-turbo","prompt":"Forest"}`

	worker := &desktopMediaChat{}
	server := NewServer(Config{Chat: worker, Features: &Features{ModelCatalog: worker, Files: worker, Images: worker}})
	requestWithGrant := func(grantCtx context.Context, handler desktopHandlerFunc, body string, want int) string {
		t.Helper()
		r := httptest.NewRequestWithContext(t.Context(), "POST", "/", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		handler(w, r, localsecurity.DesktopGrant{Context: grantCtx})
		if w.Code != want {
			t.Fatalf("status %d, expected %d", w.Code, want)
		}
		return strings.TrimSpace(w.Body.String())
	}
	request := func(handler desktopHandlerFunc, body string, want int) string {
		t.Helper()
		return requestWithGrant(t.Context(), handler, body, want)
	}
	request(server.desktopOCR, strings.Replace(ocr, "Receipt.PNG", "../photo.png", 1), 400)
	request(server.desktopOCR, strings.Replace(ocr, "YWJj", "?", 1), 400)
	request(server.desktopOCR, strings.Replace(ocr, `"YWJj"`, `[1,2]`, 1), 400)
	request(server.desktopOCR, strings.Replace(ocr, ".PNG", ".exe", 1), 400)
	request(server.desktopTranscribe, strings.Replace(speech, `"en"`, `"xx"`, 1), 400)
	request(server.desktopTranscribe, strings.Replace(speech, ".m4a", ".pdf", 1), 400)
	request(server.desktopImage, image+"{}", 400)
	request(server.desktopImage, strings.Replace(image, "Forest", strings.Repeat("a", 1001), 1), 400)
	request(server.desktopImage, strings.Replace(image, "Forest", "  ", 1), 400)
	request(server.desktopOCR, strings.Replace(ocr, localmodels.OCRModelID, localmodels.BackgroundModelID, 1), 422)
	request(server.desktopOCR, strings.Replace(ocr, localmodels.OCRModelID, localmodels.WhisperSmallID, 1), 422)
	request(server.desktopTranscribe, strings.Replace(speech, localmodels.WhisperSmallID, "whisper-tiny", 1), 422)
	request(server.desktopImage, strings.Replace(image, localmodels.SDTurboID, localmodels.PixelPartyXLID, 1), 422)
	request(server.desktopImage, strings.Replace(image, localmodels.SDTurboID, "remote", 1), 422)
	if worker.calls != 0 {
		t.Fatal("invalid input reached worker")
	}

	// JSONEncoder can escape every slash in the base64 representation.
	escaped := strings.Repeat(`\/`, 4<<20)
	request(server.desktopOCR, strings.Replace(ocr, "YWJj", escaped, 1), 200)
	if len(worker.file.Data) != 3<<20 {
		t.Fatal("unexpected decoded file size")
	}

	result := request(server.desktopOCR, ocr, 200)
	if result != `{"text":"Recognized"}` || worker.model != localmodels.OCRModelID ||
		worker.file.Name != "input.png" || string(worker.file.Data) != "abc" || worker.language != "" {
		t.Fatal("unexpected OCR exchange")
	}
	result = request(server.desktopTranscribe, speech, 200)
	if result != `{"text":"Recognized"}` || worker.model != localmodels.WhisperSmallID ||
		worker.language != "en" || worker.file.Name != "input.m4a" {
		t.Fatal("unexpected transcription exchange")
	}
	result = request(server.desktopImage, image, 200)
	if result != `{"png_base64":"UE5H"}` || worker.model != localmodels.SDTurboID || worker.prompt != "Forest" {
		t.Fatal("unexpected image exchange")
	}

	worker.fail = errors.New("private worker diagnostics")
	if result := request(server.desktopOCR, ocr, 502); strings.Contains(result, "private") || strings.Contains(result, "Recognized") {
		t.Fatal("worker error exposed private information")
	}
	worker.beforeReturn = func() { worker.inventoryErr = errors.New("private inventory error") }
	if result := request(server.desktopOCR, ocr, 503); strings.Contains(result, "private") || !strings.Contains(result, `"code":"unavailable"`) {
		t.Fatal("expected a generic inventory error")
	}
	worker.inventoryErr = nil
	for _, tc := range []struct {
		handler desktopHandlerFunc
		body    string
		err     error
	}{
		{server.desktopOCR, ocr, nil},
		{server.desktopTranscribe, speech, context.Canceled},
		{server.desktopImage, image, nil},
	} {
		worker.fail = errors.New("private worker error")
		worker.beforeReturn = func() { worker.removed = worker.model }
		if result := request(tc.handler, tc.body, 422); !strings.Contains(result, `"code":"model_unavailable"`) || strings.Contains(result, "private") {
			t.Fatal("expected model removal to be reported after a failed media operation")
		}
		worker.removed = ""
		worker.fail = tc.err
		grantCtx, cancel := context.WithCancel(t.Context())
		worker.beforeReturn = cancel
		result := requestWithGrant(grantCtx, tc.handler, tc.body, 401)
		if !strings.Contains(result, `"code":"disconnected"`) || strings.Contains(result, "Recognized") || strings.Contains(result, "UE5H") {
			t.Fatal("expected a disconnection error without media output")
		}
	}
}

func TestDesktopToolCancellation(t *testing.T) {
	service := &desktopMediaChat{}
	server := NewServer(Config{Chat: service, Features: &Features{ModelCatalog: service, Files: service, Images: service}})
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	r := httptest.NewRequestWithContext(ctx, "POST", "/", nil)
	w := httptest.NewRecorder()
	server.desktopToolReply(w, r, localsecurity.DesktopGrant{Context: t.Context()}, localmodels.OCRModelID, "ocr", "ignored", ctx.Err())
	if w.Body.Len() != 0 {
		t.Fatal("unexpected response after client cancellation")
	}

	w = httptest.NewRecorder()
	server.desktopToolReply(w, r, localsecurity.DesktopGrant{Context: ctx}, localmodels.OCRModelID, "ocr", "ignored", ctx.Err())
	if w.Code != 401 || !strings.Contains(w.Body.String(), `"code":"disconnected"`) {
		t.Fatal("request cancellation masked grant revocation")
	}
}

func TestDesktopFileBytes(t *testing.T) {
	if data, ok := desktopFileBytes("YQ==", 1); !ok || string(data) != "a" {
		t.Fatal("rejected exact size")
	}
	for _, value := range []string{"", "YQ==\n", "YQ", "YR==", "YWI=", "YWJjZA=="} {
		if _, ok := desktopFileBytes(value, 1); ok {
			t.Fatal("accepted oversized or malformed data")
		}
	}
}
