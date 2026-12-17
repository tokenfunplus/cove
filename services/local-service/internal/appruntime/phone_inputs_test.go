package appruntime

import (
	"bytes"
	"encoding/binary"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

func TestPhoneInputsNeedCurrentCopyGrantsAndReadyModels(t *testing.T) {
	a, host, _, _ := phoneModelFixture(t)
	pkg, err := FromFiles(map[string][]byte{
		"manifest.json": []byte(`{"format":"cove.browser-app/1","publisher":"personal","app":"reader","name":"Reader","version":"1.0.0","entry":"index.html","capabilities":["images.recognize","images.extractText","speech.transcribe"]}`),
		"index.html":    []byte("<title>Reader</title>"),
	})
	if err != nil {
		t.Fatal(err)
	}
	preview, err := a.Preview("owner", pkg)
	if err != nil {
		t.Fatal(err)
	}
	app, err := a.Install(t.Context(), "owner", preview.ID, "", "Reader", []string{"images.recognize", "speech.transcribe"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	var c PhoneCopy
	for _, candidate := range a.PhoneCopies() {
		if candidate.ID == app.ID {
			c = candidate
		}
	}
	if c.ID == "" {
		t.Fatal("missing copy")
	}
	for _, id := range []string{"smolvlm2-500m", localmodels.OCRModelID, "whisper-tiny"} {
		model, err := localmodels.Lookup(id)
		if err != nil {
			t.Fatal(err)
		}
		host.models = append(host.models, localmodels.Status{Model: model, State: "installed", RuntimeReady: true})
	}
	inputs := func(copy PhoneCopy) PhoneModels {
		caps := PhoneModels{copy: copy}
		a.inventory(t.Context()).inputs(copy, &caps)
		return caps
	}
	caps := inputs(c)
	if !caps.AllowsInput("images.recognize") || !caps.AllowsInput("speech.transcribe") || caps.AllowsInput("images.extractText") {
		t.Fatal("incorrect input grants")
	}
	other := host.models[len(host.models)-1]
	other.ID = "another-transcriber"
	host.models = append([]localmodels.Status{other}, host.models...)
	recheck := PhoneModels{copy: c, transcriptionID: caps.transcriptionID}
	a.inventory(t.Context()).inputs(c, &recheck)
	if !recheck.AllowsInput("speech.transcribe") || recheck.transcriptionID != caps.transcriptionID {
		t.Fatal("new model displaced pinned transcription")
	}
	host.models[len(host.models)-1].RuntimeReady = false
	recheck = PhoneModels{copy: c, transcriptionID: caps.transcriptionID}
	a.inventory(t.Context()).inputs(c, &recheck)
	if recheck.AllowsInput("speech.transcribe") {
		t.Fatal("unavailable pinned model replaced")
	}
	host.models = host.models[1:]
	if inputs(c).AllowsInput("speech.transcribe") {
		t.Fatal("unavailable model offered")
	}
	c.Revision++
	if inputs(c).AllowsInput("images.recognize") {
		t.Fatal("stale copy offered a model")
	}
}

func TestPhoneWAVUsesMono16KPCM(t *testing.T) {
	pcm := []byte{0, 1, 2, 3}
	b := phoneWAV(pcm)
	le := binary.LittleEndian
	if len(b) != 48 || string(b[:4]) != "RIFF" || string(b[8:16]) != "WAVEfmt " || le.Uint16(b[22:]) != 1 || le.Uint32(b[24:]) != 16000 || le.Uint16(b[34:]) != 16 || le.Uint32(b[40:]) != 4 || !bytes.Equal(b[44:], pcm) {
		t.Fatal("incorrect audio format")
	}
}
