package chat

import (
	"strings"
	"unicode/utf8"
)

type AppMatch struct {
	Panel    int     `json:"panel"`
	Distance float64 `json:"distance"`
}

// SuggestApps ranks panel descriptions and examples on the device.
// The output identifies catalog entries only. No App runs during matching.
func SuggestApps(instruction string, panels [][]string) []AppMatch {
	matches := []AppMatch{}
	text := strings.TrimSpace(instruction)
	if text == "" || strings.ContainsRune(text, 0) || utf8.RuneCountInString(text) > 320 || len(panels) == 0 || len(panels) > 24 {
		return matches
	}
	for _, examples := range panels {
		if len(examples) == 0 || len(examples) > 4 {
			return matches
		}
		for _, sample := range examples {
			if strings.TrimSpace(sample) == "" || strings.ContainsRune(sample, 0) || utf8.RuneCountInString(sample) > 160 {
				return matches
			}
		}
	}
	if rejectsAppUse.MatchString(text) {
		return matches
	}
	if end := excludedAppOutput.FindStringIndex(text); end != nil {
		text = strings.TrimSpace(text[:end[0]])
	}
	if text == "" || quietAppRequest.MatchString(text) {
		return matches
	}
	native := panelDistances(text, panels)
	terms := requestedAppTerms(text)
	for index, examples := range panels {
		distance := appOutputDistance(terms, examples)
		if index < len(native) && native[index] >= 0 && (distance < 0 || native[index] < distance) {
			distance = native[index]
		}
		if distance >= 0 {
			matches = append(matches, AppMatch{Panel: index, Distance: distance})
		}
	}
	return matches
}
