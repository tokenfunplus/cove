package chat

import (
	"bytes"
	"compress/gzip"
	_ "embed"
	"io"
	"regexp"
	"slices"
	"strings"
	"sync"
	"unicode"
)

//go:embed terms/zh-en.tsv.gz
var compressedAppTerms []byte

// Load the immutable vocabulary only for requests or manifests containing Han text.
var chineseAppTerms = sync.OnceValue(func() map[string]string {
	reader, err := gzip.NewReader(bytes.NewReader(compressedAppTerms))
	if err != nil {
		return nil
	}
	defer reader.Close()
	data, err := io.ReadAll(reader)
	if err != nil {
		return nil
	}
	terms := make(map[string]string)
	for line := range strings.SplitSeq(string(data), "\n") {
		if word, translations, ok := strings.Cut(line, "\t"); ok {
			terms[word] = translations
		}
	}
	return terms
})

// Restrict additional lexical evidence to requests to do something. In particular,
// a discussion of an artifact or a request to avoid one can name it verbatim.
var quietAppRequest = regexp.MustCompile(`(?i)\b(?:do not|don['’]t|no need to|never (?:use|open)|just answer)\b|` +
	`^(?:what (?:is|are)|what['’]s|how does|why (?:do|does|is))\b|\b(?:explain|tell me) (?:what|why|how)\b|` +
	`(?:\x{4e0d}\x{8981}|\x{4e0d}\x{7528}|\x{4e0d}\x{5fc5}|\x{65e0}\x{9700}|\x{7121}\x{9700}|\x{522b}\x{7528}|\x{5225}\x{7528}|\x{4ec0}\x{4e48}\x{662f}|\x{4ec0}\x{9ebc}\x{662f}|\x{662f}\x{4ec0}\x{4e48}|\x{662f}\x{4ec0}\x{9ebc}|\x{76f4}\x{63a5}\x{5728}\x{804a}\x{5929}\x{91cc}\x{56de}\x{7b54}|\x{76f4}\x{63a5}\x{5728}\x{804a}\x{5929}\x{88e1}\x{56de}\x{7b54})`)

// Ignore an explicitly excluded output when ranking the positive request.
var rejectsAppUse = regexp.MustCompile(`(?i)\b(?:without|avoid|don['’]t|do not|no need to)\s+(?:(?:using|opening|launching|use|open|launch)\s+)?(?:an? |any |external )*apps?\b|(?:\x{4e0d}\x{8981}|\x{4e0d}\x{7528}|\x{5225}|\x{522b})(?:\x{6253}\x{5f00}|\x{6253}\x{958b}|\x{8c03}\x{7528}|\x{8abf}\x{7528}|\x{4f7f}\x{7528})?(?:\x{4efb}\x{4f55})?(?:\x{5c0f}\x{7a0b}\x{5e8f}|\x{5c0f}\x{7a0b}\x{5f0f}|\x{61c9}\x{7528}|\x{5e94}\x{7528}|app)`)
var excludedAppOutput = regexp.MustCompile(`(?i)\s+(?:instead of|rather than|without)\b|,\s*not\b|\x{800c}\x{4e0d}\x{662f}|[，,](?:\x{4e0d}\x{8981}|\x{4e0d}\x{7528}|\x{4e0d}\x{5fc5})`)
var appActionRequest = regexp.MustCompile(`(?i)^(?:(?:please|can you|could you|would you|help me|how (?:can|do) i)\b[ ,]*)*` +
	`(?:make|create|draw|build|turn|convert|organize|visualize|map|design|generate|plan|draft|schedule|export|prepare|track|record|write|assemble|format|produce|calculate|extract|translate|group|plot|compile|put together|sketch|budget|outline|diagram)\b|` +
	`^i (?:want|need|could use)\b|^i['’]d like\b|` +
	`^(?:\x{8bf7}|\x{8acb}|\x{5e2e}\x{6211}|\x{5e6b}\x{6211}|\x{6211}\x{60f3}|\x{6211}\x{8981}|\x{6211}\x{9700}\x{8981}|\x{9ebb}\x{70e6}|\x{9ebb}\x{7169}|\x{80fd}\x{5426}|\x{80fd}\x{4e0d}\x{80fd}|\x{80fd}\x{5e2e}|\x{80fd}\x{5e6b}|\x{53ef}\x{4ee5}|\x{53ef}\x{5426}|\x{628a}|\x{5c06}|\x{5c07}|\x{7ed9}|\x{7d66}|\x{6839}\x{636e}|\x{6839}\x{64da}|\x{7528}|\x{505a}|\x{753b}|\x{756b}|\x{751f}\x{6210}|\x{6574}\x{7406}|\x{521b}\x{5efa}|\x{5efa}\x{7acb}|\x{88fd}\x{4f5c}|\x{5236}\x{4f5c})`)
var appTargetStart = regexp.MustCompile(`(?i)\b(?:into|as)\s+|(?:\x{505a}\x{6210}|\x{5236}\x{6210}|\x{88fd}\x{6210}|\x{53d8}\x{6210}|\x{8b8a}\x{6210}|\x{753b}\x{6210}|\x{756b}\x{6210}|\x{6574}\x{7406}\x{6210}|\x{8f6c}\x{6362}\x{6210}|\x{8f49}\x{63db}\x{6210}|\x{8f6c}\x{6210}|\x{8f49}\x{6210}|\x{751f}\x{6210}|\x{8f6c}\x{6362}\x{4e3a}|\x{8f49}\x{63db}\x{70ba}|\x{6574}\x{7406}\x{4e3a}|\x{6574}\x{7406}\x{70ba})|\x{4e00}[\x{4efd}\x{4e2a}\x{500b}\x{5f20}\x{5f35}\x{5957}\x{7ec4}\x{7d44}]`)
var appConversionVerb = regexp.MustCompile(`(?i)\b(?:turn|convert|organize|format)\z`)
var appInto = regexp.MustCompile(`(?i)\binto\s+`)
var appTargetEnd = regexp.MustCompile(`(?i)\s+(?:from|of|for|with|using|based on|out of)\s+`)
var appSentenceEnd = regexp.MustCompile(`[。！？.!?;；\n]+`)
var appWords = regexp.MustCompile(`[\p{Latin}\p{N}]+|[\p{Han}]+`)

// Treat the requested output separately from its input, e.g. "convert X into Y"
// and "make Y from X". Apply the same rule to the App author's descriptions.
func appOutput(text, action string) string {
	// In "turn notes from a meeting into flashcards", the input can have its
	// own qualifier before the conversion. Start at the explicit destination.
	if appConversionVerb.MatchString(action) {
		if into := appInto.FindStringIndex(text); into != nil {
			text = text[into[1]:]
		}
	}
	if end := appTargetEnd.FindStringIndex(text); end != nil {
		text = text[:end[0]]
	}
	if starts := appTargetStart.FindAllStringIndex(text, -1); len(starts) > 0 {
		text = text[starts[len(starts)-1][1]:]
	}
	return text
}

var appFiller = strings.Fields("a an the and or this that these those my me i our you it them to some simple new out idea visually")

// In phrases such as "map out these ideas", the verb itself names the operation.
var appOperationVerbs = strings.Fields("map plot plan schedule sketch budget outline diagram translate")

func appWord(word string) string {
	if len(word) > 4 && strings.HasSuffix(word, "ies") {
		return word[:len(word)-3] + "y"
	}
	if len(word) > 3 && strings.HasSuffix(word, "s") && !strings.HasSuffix(word, "ss") && !strings.HasSuffix(word, "is") && !strings.HasSuffix(word, "us") {
		return strings.TrimSuffix(word, "s")
	}
	return word
}

// A term has a literal form and, for a Chinese compound, short English glosses.
type appTerm []string

func appOutputTerms(text string) []appTerm {
	var result []appTerm
	for _, token := range appWords.FindAllString(strings.ToLower(text), -1) {
		runes := []rune(token)
		if !unicode.Is(unicode.Han, runes[0]) {
			result = append(result, appTerm{appWord(token)})
			continue
		}
		table := chineseAppTerms()
		for len(runes) > 0 {
			size := min(8, len(runes))
			for size > 1 && table[string(runes[:size])] == "" {
				size--
			}
			word := string(runes[:size])
			runes = runes[size:]
			if size == 1 {
				continue
			}
			forms := appTerm{word}
			for gloss := range strings.SplitSeq(table[word], "|") {
				words := strings.Fields(strings.ReplaceAll(gloss, "-", " "))
				for i := range words {
					words[i] = appWord(words[i])
				}
				forms = append(forms, strings.Join(words, " "))
			}
			result = append(result, forms)
		}
	}
	return result
}

func requestedAppTerms(text string) []appTerm {
	request := appActionRequest.FindStringIndex(text)
	if request == nil {
		return nil
	}
	clause := text[request[1]:]
	// A leading request verb can translate to the same word as the
	// requested output. Keep the output and its subject for ranking.
	clause = strings.TrimPrefix(clause, "\u5b89\u6392")
	if end := appSentenceEnd.FindStringIndex(clause); end != nil {
		clause = clause[:end[0]]
	}
	terms := appOutputTerms(appOutput(clause, text[:request[1]]))
	result := terms[:0]
	for _, term := range terms {
		if !slices.Contains(appFiller, term[0]) {
			result = append(result, term)
		}
	}
	if len(result) == 0 {
		words := strings.Fields(strings.ToLower(text[:request[1]]))
		if verb := words[len(words)-1]; slices.Contains(appOperationVerbs, verb) {
			return []appTerm{{verb}}
		}
	}
	return result
}

// Require coverage of the requested terms in one output description. Do not pool
// isolated words from unrelated actions, or across different installed Apps.
func appOutputDistance(request []appTerm, examples []string) float64 {
	best := -1.0
	if len(request) == 0 {
		return best
	}
	for _, example := range examples {
		for _, clause := range appSentenceEnd.Split(example, -1) {
			if clause == "" {
				continue
			}
			distance := matchAppOutput(request, appOutput(clause, appActionRequest.FindString(strings.TrimSpace(clause))))
			if distance >= 0 && (best < 0 || distance < best) {
				best = distance
			}
		}
	}
	return best
}

func matchAppOutput(request []appTerm, output string) float64 {
	terms := appOutputTerms(output)
	available := make(map[string]bool)
	var literal []string
	for _, term := range terms {
		literal = append(literal, term[0])
		for _, form := range term {
			available[form] = true
			// Match activity nouns to base verbs in translated output terms.
			if len(form) > 5 && strings.HasSuffix(form, "ing") {
				available[strings.TrimSuffix(form, "ing")] = true
			}
			for word := range strings.FieldsSeq(form) {
				available[word] = true
			}
		}
	}
	phrase := " " + strings.Join(literal, " ") + " "
	hits, literalHits := 0, 0
	used := make(map[string]bool)
	for _, term := range request {
		if strings.Contains(phrase, " "+term[0]+" ") {
			literalHits++
		}
		for _, form := range term {
			// Two translated terms can collapse to the same broad verb.
			if !used[form] && (available[form] || strings.Contains(phrase, " "+form+" ")) {
				used[form] = true
				hits++
				break
			}
		}
	}
	// Keep equivalent outputs inside the chooser's distance window. Prefer a
	// literal match when a localized example and a translated example tie.
	switch {
	case literalHits == len(request):
		return 0.025
	case hits == len(request):
		return 0.035
	case hits >= 2 && hits*3 >= len(request)*2:
		return 0.08
	default:
		return -1
	}
}
