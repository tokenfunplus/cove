package api

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

func (s *Server) browserSpeechAutoplay(w http.ResponseWriter, r *http.Request) {
	if s.browserAppsRuntime == nil {
		http.NotFound(w, r)
		return
	}
	var input struct {
		Generation uint64 `json:"generation"`
		Revision   uint64 `json:"revision"`
		Enabled    *bool  `json:"enabled"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1024)
	if !appInput(w, r, &input) {
		return
	}
	if input.Enabled == nil {
		writeError(w, 400, "validation", "Choose whether to enable automatic reading.")
		return
	}
	err := s.browserAppsRuntime.SetSpeechAutoplay(r.Context(), r.PathValue("copy"), input.Generation, input.Revision, *input.Enabled)
	browserReply(w, map[string]bool{"enabled": *input.Enabled}, err)
}

// Only the trusted host can request WAV data after the user approves reading.
func (s *Server) browserSpeech(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	rt := s.browserAppsRuntime
	host, ok := s.chat.(interface {
		StartBrowserAppSpeech(context.Context, string, string, speech.Request) (speech.JobStatus, error)
		FinishBrowserAppSpeech(context.Context, string, string, string) ([]byte, error)
	})
	session, signedIn := localsecurity.SessionFromRequest(r)
	if rt == nil || !ok || !signedIn {
		writeError(w, 503, "unavailable", "Local speech is unavailable.")
		return
	}
	var input struct {
		Generation    uint64  `json:"generation"`
		Revision      uint64  `json:"revision"`
		Text          string  `json:"text"`
		Role          string  `json:"role,omitempty"`
		Rate          float64 `json:"rate"`
		Autoplay      bool    `json:"autoplay,omitempty"`
		Language      string  `json:"language,omitempty"`
		Calm          bool    `json:"calm,omitempty"`
		CameraModelID string  `json:"cameraModelId,omitempty"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32<<10)
	if !appInput(w, r, &input) {
		return
	}
	ctx, copyID := r.Context(), r.PathValue("copy")
	method := "speech.read"
	if input.Autoplay {
		method = "speech.autoplay"
	}
	rt.Store.Changes.Lock()
	app, err := rt.ReviewedHostApp(copyID, input.Generation, input.Revision, method)
	if err != nil {
		rt.Store.Changes.Unlock()
		browserReply(w, nil, err)
		return
	}
	modelID, voiceID := "", ""
	if input.Language == "" {
		modelID = speech.JapaneseModelID
	}
	if input.Role != "" {
		role, err := app.ModelRole(input.Role)
		if err != nil {
			rt.Store.Changes.Unlock()
			browserReply(w, nil, err)
			return
		}
		modelID, voiceID = role.SpeechModelID, role.VoiceID
	}
	if input.CameraModelID != "" {
		// The host camera sheet may select a registered model without changing
		// saved speech settings. A role still owns its model and voice.
		if err := rt.CheckHostReview(copyID, input.Generation, input.Revision, "camera.capture"); err != nil {
			rt.Store.Changes.Unlock()
			browserReply(w, nil, err)
			return
		}
		model, lookupErr := speech.Lookup(input.CameraModelID)
		if lookupErr != nil || !model.Supports(input.Language) || input.Autoplay || input.Calm ||
			(input.Role != "" && modelID != model.ID) || utf8.RuneCountInString(input.Text) > 64 {
			rt.Store.Changes.Unlock()
			writeError(w, http.StatusBadRequest, "validation", "Choose a compatible camera voice and a short cue.")
			return
		}
		modelID = model.ID
	}
	request := speech.Request{
		Text: input.Text, Language: input.Language, ModelID: modelID, VoiceID: voiceID,
		SpeedMultiplier: input.Rate,
	}
	if input.Calm {
		request.AbsoluteSpeed = input.Rate
		request.SpeedMultiplier = 0
	}
	job, err := host.StartBrowserAppSpeech(ctx, copyID, session.ID, request)
	rt.Store.Changes.Unlock()
	if err != nil {
		writeSpeechError(w, err)
		return
	}
	audio, err := host.FinishBrowserAppSpeech(ctx, copyID, session.ID, job.ID)
	if err != nil {
		writeSpeechError(w, err)
		return
	}
	if err = rt.CheckHostReview(copyID, input.Generation, input.Revision, method); err != nil {
		browserReply(w, nil, err)
		return
	}
	if input.CameraModelID != "" {
		if err = rt.CheckHostReview(copyID, input.Generation, input.Revision, "camera.capture"); err != nil {
			browserReply(w, nil, err)
			return
		}
	}
	w.Header().Set("Content-Type", "audio/wav")
	w.Header().Set("Content-Length", strconv.Itoa(len(audio)))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Cove-Speech-Volume", strconv.FormatFloat(job.Volume, 'f', -1, 64))
	w.Header().Set("X-Cove-Speech-Rate", strconv.FormatFloat(job.PlaybackRate, 'f', -1, 64))
	w.Header().Set("X-Cove-Speech-Model", url.PathEscape(job.ModelName))
	w.Header().Set("X-Cove-Speech-Voice", url.PathEscape(job.VoiceName))
	_, _ = w.Write(audio)
}
