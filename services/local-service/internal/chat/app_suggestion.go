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
	for index, distance := range panelDistances(text, panels) {
		if distance >= 0 {
			matches = append(matches, AppMatch{Panel: index, Distance: distance})
		}
	}
	return matches
}
