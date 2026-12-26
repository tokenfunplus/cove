package chat

import (
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

type AppMatch struct {
	Panel    int     `json:"panel"`
	Distance float64 `json:"distance"`
}

// Keep informational and conversational turns out of both suggestion paths.
var conversational = regexp.MustCompile(`(?i)\b(?:explain|translate|tell me a joke|just chat|what does|why is|why are)\b|` +
	`(?:\x{89e3}\x{91ca}|\x{89e3}\x{91cb}|\x{7ffb}\x{8bd1}|\x{7ffb}\x{8b6f}|\x{4e3a}\x{4ec0}\x{4e48}|\x{70ba}\x{4ec0}\x{9ebc}|\x{804a}\x{804a}|\x{7b11}\x{8bdd}|\x{7b11}\x{8a71})`)

// A close sentence vector can still represent unrelated Han text. Require
// distinct compounds from a single example and an action or the same final
// question (for example, a request whose input quantities have changed).
func corroboratesPanel(text string, terms []appTerm, sample string, action bool) bool {
	if !action {
		end := strings.LastIndexAny(text, ",\uff0c")
		if end < 0 || !strings.HasSuffix(sample, text[end:]) {
			return false
		}
	}
	return sharesPanelTerms(terms, sample)
}

func sharesPanelTerms(terms []appTerm, sample string) bool {
	first := ""
	for _, term := range terms {
		word := term[0]
		if len(term) < 2 || !strings.Contains(sample, word) {
			continue
		}
		if first != "" && word != first {
			return true
		}
		first = word
	}
	return false
}

var intentLead = regexp.MustCompile(`(?i)^(?:i (?:want|need|could use)|i['’]d like)\s+(?:(?:you\s+)?to\s+)?`)
var intentModifier = regexp.MustCompile(`(?i)^(?:please|just)\s+`)

// Keep the same operation for suppression and ranking. A prefix like "I want
// you to" must not hide a conversion verb when its source contains "from".
func appRequestPrefix(text string) string {
	lead := intentLead.FindString(text)
	if lead == "" {
		return appActionRequest.FindString(text)
	}
	rest := text[len(lead):]
	for {
		// Match a whole phrase such as "just chat" before skipping "just".
		if at := conversational.FindStringIndex(rest); at != nil && at[0] == 0 {
			return text[:len(text)-len(rest)+at[1]]
		}
		modifier := intentModifier.FindString(rest)
		if modifier == "" {
			return text[:len(text)-len(rest)] + appActionRequest.FindString(rest)
		}
		rest = rest[len(modifier):]
	}
}

func quietPanelRequest(text string) bool {
	if quietAppRequest.MatchString(text) {
		return true
	}
	// A conversion may mention a conversation or translation in the source.
	// Keep the leading operation, so "translate X into Y" still stays quiet.
	if request := appRequestPrefix(text); request != "" {
		return conversational.MatchString(request) || conversational.MatchString(appOutput(text[len(request):], request))
	}
	return conversational.MatchString(text)
}

// Compare full request clauses, so a long description of the inputs does not
// drown out a specific instruction from an installed panel's examples.
var panelClause = regexp.MustCompile(`[,;.!?\n\x{ff0c}\x{3002}\x{ff1b}\x{ff01}\x{ff1f}]+`)
var panelCount = regexp.MustCompile(`[0-9\x{4e00}\x{4e8c}\x{4e24}\x{5169}\x{4e09}\x{56db}\x{4e94}\x{516d}\x{4e03}\x{516b}\x{4e5d}\x{5341}]+`)

func panelInstructions(text string) []string {
	var result []string
	for _, part := range panelClause.Split(strings.ToLower(text), -1) {
		part = strings.TrimSpace(part)
		if !appActionRequest.MatchString(part) && !strings.HasPrefix(part, "\u6309") {
			continue
		}
		// Only allow number variation inside a substantial, otherwise
		// identical request. Never rank panels on a shared quantity alone.
		key := panelCount.ReplaceAllString(part, "#")
		if utf8.RuneCountInString(strings.ReplaceAll(key, "#", "")) >= 6 {
			result = append(result, key)
		}
	}
	return result
}

// An identical final question also works on devices without an embedding
// model. Require two shared subject terms outside the question itself.
func panelQuestion(text string) (string, []appTerm) {
	if !strings.HasSuffix(text, "?") && !strings.HasSuffix(text, "\uff1f") {
		return "", nil
	}
	end := strings.LastIndexAny(text, ",\uff0c")
	if end < 0 {
		return "", nil
	}
	return text[end:], appOutputTerms(text[:end])
}

func matchesPanelInstruction(instructions []string, question string, subjects []appTerm, examples []string) bool {
	if len(instructions) == 0 && question == "" {
		return false
	}
	for _, sample := range examples {
		if question != "" {
			if prefix, ok := strings.CutSuffix(sample, question); ok && sharesPanelTerms(subjects, prefix) {
				return true
			}
		}
		for _, clause := range panelInstructions(sample) {
			if slices.Contains(instructions, clause) {
				return true
			}
		}
	}
	return false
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
	if text == "" || quietPanelRequest(text) {
		return matches
	}
	// Native distances have different scales across the two supported languages.
	// Require an action for semantic fallback. Exact examples also work offline.
	limit := 0.76
	var compounds []appTerm
	if strings.ContainsFunc(text, func(r rune) bool { return unicode.Is(unicode.Han, r) }) {
		limit = 0.26
		compounds = appOutputTerms(text)
	}
	var native []float64
	action := appActionRequest.MatchString(text)
	if action || len(compounds) >= 2 {
		native = panelDistances(text, panels)
	}
	terms := requestedAppTerms(text)
	instructions := panelInstructions(text)
	question, subjects := panelQuestion(text)
	for index, examples := range panels {
		distance := appOutputDistance(terms, examples)
		if slices.ContainsFunc(examples, func(sample string) bool { return strings.EqualFold(strings.TrimSpace(sample), text) }) {
			distance = 0
		} else if (distance < 0 || distance > 0.06) && matchesPanelInstruction(instructions, question, subjects, examples) {
			distance = 0.06
		} else if index < len(native) && native[index] >= 0 && native[index] <= limit && (distance < 0 || native[index] < distance) {
			if len(compounds) == 0 || slices.ContainsFunc(examples, func(example string) bool {
				return corroboratesPanel(text, compounds, example, action)
			}) {
				distance = native[index]
			}
		}
		if distance >= 0 {
			matches = append(matches, AppMatch{Panel: index, Distance: distance})
		}
	}
	return matches
}
