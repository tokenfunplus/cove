package localmodels

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"time"
)

// The signed companion is optional. Resolving its location does not launch
// speech services or enumerate installed languages at startup.
func wordTimingExecutable() string {
	if runtime.GOOS != "darwin" {
		return ""
	}
	exe, err := os.Executable()
	if err != nil || !filepath.IsAbs(exe) {
		return ""
	}
	return filepath.Join(filepath.Dir(exe), "cove-word-timing")
}

func (m *Manager) hasWordTiming() bool {
	if !filepath.IsAbs(m.timingExecutable) {
		return false
	}
	info, err := os.Lstat(m.timingExecutable)
	return err == nil && info.Mode().IsRegular() && info.Mode()&0111 != 0
}

// The host selects a language, optionally followed by script and region.
// The companion rechecks that the exact language is installed at inference.
var timingLocale = regexp.MustCompile(`^[a-z]{2,3}(_[A-Z][a-z]{3})?(_([A-Z]{2}|[0-9]{3}))?$`)

func wordLocale(transcriber string) string {
	locale, ok := strings.CutPrefix(transcriber, "word-timing-")
	if !ok || !timingLocale.MatchString(locale) {
		return ""
	}
	return locale
}

// WordTimingLocales is used only when the foreground segments review requests
// the on-device options. Ordinary model inventories omit this information.
func (m *Manager) WordTimingLocales(ctx context.Context) []string {
	if !m.hasWordTiming() || ctx.Err() != nil || m.lifetime.Err() != nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	stop := context.AfterFunc(m.lifetime, cancel)
	defer stop()
	data, err := processingOutput(ctx, m.timingExecutable, []string{"--locales"}, 4096)
	var installed []string
	if err != nil || json.Unmarshal(data, &installed) != nil || len(installed) > 128 {
		return nil
	}
	var locales []string
	for _, locale := range installed {
		if timingLocale.MatchString(locale) && !slices.Contains(locales, locale) {
			locales = append(locales, locale)
		}
	}
	return locales
}

// Allow 20 word or character intervals per second over five minutes, matching
// the native companion. Managed voice activity segments keep their own limit.
const maxWordIntervals = 6_000

func (m *Manager) runWordTiming(ctx context.Context, locale, source string) (ToolResult, error) {
	data, err := processingOutput(ctx, m.timingExecutable, []string{locale, source}, 2<<20)
	if err != nil {
		return ToolResult{}, err
	}
	result, err := parseToolOutputWithSegmentLimit(SegmentsID, data, maxWordIntervals)
	if err != nil {
		return ToolResult{}, err
	}
	for _, segment := range result.Segments {
		if strings.TrimSpace(segment.Text) == "" {
			return ToolResult{}, errors.New("The word timing result is missing text.")
		}
	}
	return ToolResult{Segments: result.Segments}, nil
}
