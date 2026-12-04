package api

import (
	"context"
	"net/http"
	"strconv"

	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

// Only the trusted host can request WAV data after the user approves reading.
func (s *Server) browserSpeech(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	rt := s.browserAppsRuntime
	host, ok := s.chat.(interface {
		StartBrowserAppSpeech(context.Context, string, string, string, float64, string, string) (speech.JobStatus, error)
		FinishBrowserAppSpeech(context.Context, string, string, string) ([]byte, error)
	})
	session, signedIn := localsecurity.SessionFromRequest(r)
	if rt == nil || !ok || !signedIn {
		writeError(w, 503, "unavailable", "Local speech is unavailable.")
		return
	}
	var input struct {
		Generation uint64  `json:"generation"`
		Revision   uint64  `json:"revision"`
		Text       string  `json:"text"`
		Role       string  `json:"role,omitempty"`
		Rate       float64 `json:"rate"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32<<10)
	if !appInput(w, r, &input) {
		return
	}
	ctx, copyID := r.Context(), r.PathValue("copy")
	rt.Store.Changes.Lock()
	app, err := rt.ReviewedHostApp(copyID, input.Generation, input.Revision, "speech.read")
	if err != nil {
		rt.Store.Changes.Unlock()
		browserReply(w, nil, err)
		return
	}
	modelID, voiceID := speech.JapaneseModelID, ""
	if input.Role != "" {
		role, err := app.ModelRole(input.Role)
		if err != nil {
			rt.Store.Changes.Unlock()
			browserReply(w, nil, err)
			return
		}
		modelID, voiceID = role.SpeechModelID, role.VoiceID
	}
	job, err := host.StartBrowserAppSpeech(ctx, copyID, session.ID, input.Text, input.Rate, modelID, voiceID)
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
	if err = rt.CheckHostReview(copyID, input.Generation, input.Revision, "speech.read"); err != nil {
		browserReply(w, nil, err)
		return
	}
	w.Header().Set("Content-Type", "audio/wav")
	w.Header().Set("Content-Length", strconv.Itoa(len(audio)))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Cove-Speech-Volume", strconv.FormatFloat(job.Volume, 'f', -1, 64))
	_, _ = w.Write(audio)
}
