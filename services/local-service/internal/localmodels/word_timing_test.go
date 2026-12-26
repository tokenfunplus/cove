package localmodels

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

func timingManager(t *testing.T, script string) *Manager {
	t.Helper()
	root := t.TempDir()
	helper := filepath.Join(root, "cove-word-timing")
	if err := os.WriteFile(helper, []byte("#!/bin/sh\nset -eu\n"+script), 0700); err != nil {
		t.Fatal(err)
	}
	manager := New(root, "")
	t.Cleanup(manager.Close)
	manager.timingExecutable = helper
	return manager
}

func TestWordTimingOnlyOnExplicitRequest(t *testing.T) {
	m := timingManager(t, `
echo "$1" >> "$0.calls"
case "$1" in
  --locales) echo '["en_US","zh_Hant_TW","es_419","fr","en_US","en-US","../","--bad"]';;
  zh_Hant_TW)
    test "$#" -eq 2 && test -s "$2" && test "${2##*/}" = "input.wav" || exit 1
    echo '{"segments":[{"text":"um","start":0,"end":0.3}],"locale":"private"}';;
  *) exit 1;;
esac`)
	for _, s := range m.Statuses() {
		if s.WordTiming != nil {
			t.Fatal("ordinary inventories exposed installed speech languages")
		}
	}
	if _, err := os.Stat(m.timingExecutable + ".calls"); !os.IsNotExist(err) {
		t.Fatal("ordinary inventory probed speech services")
	}
	if got := m.WordTimingLocales(t.Context()); !slices.Equal(got, []string{"en_US", "zh_Hant_TW", "es_419", "fr"}) {
		t.Fatalf("unexpected locales: %v", got)
	}
	in := ToolInput{Transcriber: "word-timing-zh_Hant_TW", File: documents.Input{Name: "sample.wav", Data: []byte{1}}}
	got, err := m.RunTool(t.Context(), "local.segments", in)
	if err != nil {
		t.Fatal(err)
	}
	if data, _ := json.Marshal(got); string(data) != `{"segments":[{"start":0,"end":0.3,"text":"um"}]}` {
		t.Fatal("the result must contain only reviewed word intervals")
	}
	if _, err = m.RunTool(t.Context(), "local.denoise", in); err == nil {
		t.Fatal("timing outside segments")
	}
	for _, bad := range []string{"../", "en_US/extra", "--locales", "en_US_XX", "en US", "english", "zh-CN"} {
		in.Transcriber = "word-timing-" + bad
		if _, err = m.RunTool(t.Context(), "local.segments", in); err == nil {
			t.Fatal("unexpected timing input", bad)
		}
	}
	if log, err := os.ReadFile(m.timingExecutable + ".calls"); err != nil || string(log) != "--locales\nzh_Hant_TW\n" {
		t.Fatal("unexpected launches")
	}
	in.Transcriber = "word-timing-en_US"
	if _, err = m.RunTool(t.Context(), "local.segments", in); err == nil {
		t.Fatal("uninstalled language fell back to a different model")
	}
}

func TestWordTimingDenseSpeech(t *testing.T) {
	// A system recognizer can return a separate time range for each character.
	m := timingManager(t, `cat "$0.json"`)
	in := ToolInput{Transcriber: "word-timing-zh_CN", File: documents.Input{Name: "sample.wav", Data: []byte{1}}}
	for _, count := range []int{1500, 1501, 6000, 6001} {
		words := make([]Interval, count)
		for i := range words {
			words[i] = Interval{
				Start: float64(i*300) / float64(count),
				End:   float64((i+1)*300) / float64(count),
				Text:  []string{"\u6211", "\u55ef", "\u60f3"}[i%3],
			}
		}
		data, err := json.Marshal(ToolResult{Segments: words})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := parseToolOutput(SegmentsID, data); (err == nil) != (count <= 1500) {
			t.Fatalf("unexpected managed segment limit at %d: %v", count, err)
		}
		if err := os.WriteFile(m.timingExecutable+".json", data, 0600); err != nil {
			t.Fatal(err)
		}
		result, err := m.RunTool(t.Context(), "local.segments", in)
		if count > 6000 {
			if err == nil {
				t.Fatal("accepted an oversized word timing result")
			}
		} else if err != nil || !slices.Equal(result.Segments, words) {
			t.Fatalf("expected %d unchanged word intervals, got %d: %v", count, len(result.Segments), err)
		}
	}
}

func TestWordTimingUnavailableOrInvalid(t *testing.T) {
	in := ToolInput{Transcriber: "word-timing-en_US", File: documents.Input{Name: "sample.wav", Data: []byte{1}}}
	m := timingManager(t, `
case "$1" in
  --locales) printf '["en_US"]%4096s' "";;
  en_US) echo '{"segments":[{"start":0,"end":0.5}]}';;
esac`)
	for _, path := range []string{m.timingExecutable, filepath.Join(t.TempDir(), "missing"), "relative"} {
		m.timingExecutable = path
		if got := m.WordTimingLocales(t.Context()); len(got) != 0 {
			t.Fatal("advertised an unavailable companion or oversized locale output")
		}
		if _, err := m.RunTool(t.Context(), "local.segments", in); err == nil {
			t.Fatal("accepted a missing companion or an empty word")
		}
	}
}

func TestWordTimingCancellation(t *testing.T) {
	m := timingManager(t, `echo "$2" > "$0.started"; exec /bin/sleep 30`)
	in := ToolInput{Transcriber: "word-timing-en_US", File: documents.Input{Name: "sample.wav", Data: []byte{1}}}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan error, 1)
	go func() {
		_, err := m.RunTool(ctx, "local.segments", in)
		done <- err
	}()
	deadline := time.After(5 * time.Second)
	var path string
	for path == "" {
		select {
		case <-deadline:
			t.Fatal("timing helper did not start")
		case err := <-done:
			t.Fatal("helper stopped before cancellation", err)
		case <-time.After(5 * time.Millisecond):
			data, _ := os.ReadFile(m.timingExecutable + ".started")
			path = strings.TrimSpace(string(data))
		}
	}
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatal("lost cancellation", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("helper ignored cancellation")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) || len(m.gate) != 0 {
		t.Fatal("temporary input or model lease retained after cancellation")
	}
}
