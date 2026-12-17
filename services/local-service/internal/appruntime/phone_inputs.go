package appruntime

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"image/jpeg"
	"image/png"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

// Inputs are ephemeral. The phone can choose a tool but never a provider,
// executable, filename, model ID or an output path.
const MaxPhoneInput = 768 << 10

func (a phoneModelInventory) inputs(c PhoneCopy, caps *PhoneModels) {
	app, err := a.Check(c.ID, c.Generation, "")
	if err != nil || app.PendingUpgrade || app.Revision != c.Revision || app.ReleaseID != c.Release || caps.copy != c {
		return
	}
	allowed := func(method string) bool {
		return HasCapability(app.Manifest, method) && slices.Contains(app.Grants, method)
	}
	vision, ocr, voice := allowed("images.recognize"), allowed("images.extractText"), allowed("speech.transcribe")
	if !vision && !ocr && !voice {
		return
	}
	models, err := a.local()
	if err != nil {
		return
	}
	for _, m := range models {
		if m.State != "installed" || !m.RuntimeReady {
			continue
		}
		switch {
		case vision && m.Role == "chat" && m.Projector != nil && caps.Vision == "" && (caps.visionID == "" || caps.visionID == m.ID):
			caps.Vision, caps.visionID = m.Name, m.ID
		case ocr && m.ID == localmodels.OCRModelID:
			caps.OCR = m.Name
		case voice && m.Role == "transcription" && caps.Transcription == "" && (caps.transcriptionID == "" || caps.transcriptionID == m.ID):
			caps.Transcription, caps.transcriptionID = m.Name, m.ID
		}
	}
}

func (p PhoneModels) AllowsInput(method string) bool {
	switch method {
	case "images.recognize":
		return p.Vision != "" && p.visionID != ""
	case "images.extractText":
		return p.OCR != ""
	case "speech.transcribe":
		return p.Transcription != "" && p.transcriptionID != ""
	}
	return false
}

func (s *Service) PhoneInputRPC(ctx context.Context, c PhoneCopy, grant PhoneModels, method, prompt string, data []byte) ([]byte, error) {
	if s == nil || s.Chat == nil || s.Store == nil || grant.copy != c || !grant.AllowsInput(method) || len(data) == 0 || len(data) > MaxPhoneInput {
		return nil, errPhoneModel
	}
	if method == "images.recognize" {
		if strings.TrimSpace(prompt) == "" || strings.ContainsRune(prompt, 0) || utf8.RuneCountInString(prompt) > 1000 {
			return nil, errPhoneModel
		}
	} else if prompt != "" {
		return nil, errPhoneModel
	}
	current := func() bool {
		if ctx.Err() != nil {
			return false
		}
		s.Store.Changes.Lock()
		defer s.Store.Changes.Unlock()
		fresh := PhoneModels{copy: c, visionID: grant.visionID, transcriptionID: grant.transcriptionID}
		(phoneModelAccess{s, s.Chat}).inventory(ctx).inputs(c, &fresh)
		if !fresh.AllowsInput(method) {
			return false
		}
		switch method {
		case "images.recognize":
			return fresh.visionID == grant.visionID
		case "speech.transcribe":
			return fresh.transcriptionID == grant.transcriptionID
		default:
			return fresh.OCR == grant.OCR
		}
	}
	if !current() {
		return nil, errPhoneModel
	}
	var text string
	var err error
	if method == "speech.transcribe" {
		// Mono signed PCM, 16 kHz, at most twenty seconds. No file container or metadata from the phone.
		if len(data)%2 != 0 || len(data) > 20*32000 {
			return nil, errPhoneModel
		}
		var output localmodels.Processed
		output, err = s.Chat.ProcessLocalFile(ctx, grant.transcriptionID, documents.Input{Name: "voice.wav", Data: phoneWAV(data)}, "")
		text = output.Text
	} else {
		cfg, e := jpeg.DecodeConfig(bytes.NewReader(data))
		if e != nil || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 2048 || cfg.Height > 2048 {
			return nil, errPhoneModel
		}
		if method == "images.extractText" {
			var output localmodels.Processed
			output, err = s.Chat.ProcessLocalFile(ctx, localmodels.OCRModelID, documents.Input{Name: "label.jpg", Data: data}, "")
			text = output.Text
		} else {
			if cfg.Width > 1024 || cfg.Height > 1024 {
				return nil, errPhoneModel
			}
			img, e := jpeg.Decode(bytes.NewReader(data))
			if e != nil {
				return nil, errPhoneModel
			}
			var buf bytes.Buffer
			if png.Encode(&buf, img) != nil {
				return nil, errPhoneModel
			}
			text, err = s.Chat.RecognizeLocalImage(ctx, grant.visionID, prompt, buf.Bytes())
		}
	}
	if err != nil || strings.TrimSpace(text) == "" || len(text) > 256<<10 || !current() {
		return nil, errPhoneModel
	}
	return json.Marshal(map[string]string{"text": text})
}

func phoneWAV(pcm []byte) []byte {
	b := make([]byte, 44+len(pcm))
	copy(b, "RIFF")
	order := binary.LittleEndian
	order.PutUint32(b[4:], uint32(len(b)-8))
	copy(b[8:], "WAVEfmt ")
	order.PutUint32(b[16:], 16)
	order.PutUint16(b[20:], 1)
	order.PutUint16(b[22:], 1)
	order.PutUint32(b[24:], 16000)
	order.PutUint32(b[28:], 32000)
	order.PutUint16(b[32:], 2)
	order.PutUint16(b[34:], 16)
	copy(b[36:], "data")
	order.PutUint32(b[40:], uint32(len(pcm)))
	copy(b[44:], pcm)
	return b
}
