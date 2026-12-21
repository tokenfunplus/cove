package intent

import (
	"cmp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Membership for a Latin phrase requires complete words. A Han phrase may
// occur in the middle of an uninterrupted run of characters.
func mentions(text, phrase string) bool {
	first, _ := utf8.DecodeRuneInString(phrase)
	if unicode.Is(unicode.Han, first) {
		return strings.Contains(text, phrase)
	}
	return phrase != "" && strings.Contains(" "+text+" ", " "+phrase+" ")
}

// A quoted instruction in a translation, label or explanation is usually
// an example, even if it contains an exact tool or app name.
func discussesWording(raw, text string) bool {
	if strings.Count(raw, "'") < 2 && !strings.ContainsAny(raw, "\"\u201c\u201d\u2018\u300c\u300d\u300e\u300f`") {
		return false
	}
	for _, cue := range []string{
		"translate", "translation", "phrase", "wording", "label", "reword", "rephrase", "button", "meaning", "reply", "respond", "said", "asked",
		"\u600e\u4e48\u56de", "\u56de\u590d", "\u56de\u7b54", "\u56de\u5e94", "\u4ed6\u8bf4", "\u5979\u8bf4", "\u540c\u4e8b\u8bf4", "\u5bf9\u65b9\u8bf4", "\u63d0\u5230",
		"\u7ffb\u8bd1", "\u8fd9\u53e5\u8bdd", "\u8fd9\u4e2a\u8bcd", "\u6587\u6848", "\u63aa\u8f9e", "\u6309\u94ae", "\u6539\u5199", "\u4ec0\u4e48\u610f\u601d",
	} {
		if mentions(text, cue) {
			return true
		}
	}
	return false
}

// A description of transparency alone does not request an image edit.
func describesBackground(text string) bool {
	for _, phrase := range []string{"\u80cc\u666f\u662f\u900f\u660e", "\u80cc\u666f\u5df2\u7ecf\u900f\u660e", "\u80cc\u666f\u5df2\u7ecf\u662f\u900f\u660e", "\u5df2\u7ecf\u662f\u900f\u660e\u80cc\u666f", "\u80cc\u666f\u672c\u6765\u5c31\u662f\u900f\u660e", "\u900f\u660e\u7684\u80cc\u666f", "background is transparent", "already has a transparent background"} {
		if !strings.Contains(text, phrase) {
			continue
		}
		for _, action := range []string{"\u53bb\u6389", "\u53bb\u9664", "\u79fb\u9664", "\u62a0", "\u6362\u6210", "\u53d8\u6210", "\u6539\u6210", "\u505a\u6210", "\u8bf7\u628a", "\u5e2e\u6211", "remove", "cut out", "make", "replace", "give"} {
			if mentions(text, action) {
				return false
			}
		}
		return true
	}
	return false
}

func negated(text string) bool {
	for _, phrase := range []string{
		"dont", "don t", "never", "without", "no need", "not", "stop suggesting",
		"\u4e0d\u8981", "\u4e0d\u7528", "\u522b\u7528", "\u4e0d\u60f3", "\u4e0d\u9700\u8981", "\u65e0\u9700", "\u522b\u6253\u5f00", "\u522b\u518d", "\u522b\u5e2e", "\u522b\u7ed9", "\u522b\u8bb0", "\u522b\u753b", "\u522b\u628a", "\u4e0d\u5fc5", "\u7981\u6b62",
	} {
		if mentions(text, phrase) {
			return true
		}
	}
	return false
}

// Keep positive clauses usable when a user declines a related task. Do not
// feed the original query's semantic matches back into this filtered request.
func clauses(raw, text string) (requested, declined string) {
	if !negated(text) {
		return text, ""
	}
	var yes, no []string
	split := strings.NewReplacer(" but ", ",", " without ", ",without ", " instead ", ",", "\u4f46\u662f", ",", "\u800c\u662f", ",").Replace(strings.ToLower(raw))
	for _, clause := range strings.FieldsFunc(split, func(c rune) bool { return strings.ContainsRune(",;.!?\n\uff0c\uff1b\u3002\uff01\uff1f", c) }) {
		if text := normalize(clause); negated(text) {
			no = append(no, text)
		} else if text != "" {
			yes = append(yes, text)
		}
	}
	return strings.Join(yes, " "), strings.Join(no, " ")
}

func declinesKind(text string, kind Kind) bool {
	switch kind {
	case App:
		return mentions(text, "app") || mentions(text, "apps") || mentions(text, "\u5e94\u7528")
	case Skill:
		return mentions(text, "tools") || mentions(text, "skills") || mentions(text, "\u5de5\u5177") || mentions(text, "\u6280\u80fd")
	case Memory:
		return mentions(text, "memory") || mentions(text, "memories") || mentions(text, "\u8bb0\u5fc6")
	}
	return false
}

// Ordinary framing words aren't by themselves evidence for a specific item.
// They remain available to the classifier as contextual features.
func informative(term string) bool {
	switch term {
	case "i", "me", "my", "the", "this", "that", "a", "an", "is", "am", "to", "and", "or", "from", "for", "of", "in",
		"it", "on", "by", "with", "as", "if", "be", "are", "was", "what", "when", "why",
		"how", "can", "you", "your", "could", "would", "will", "do", "does", "please",
		"help", "about", "up", "at", "today", "more", "get", "make", "open", "find", "choose",
		"use", "show", "tell", "like", "want", "prefer", "favorite", "preferred", "remember", "usual",
		"saved", "memory", "app", "apps", "local", "usually", "previous", "normally", "regular", "always",
		"\u6211\u7684", "\u4f60\u7684", "\u8bf7\u5e2e", "\u5e2e\u6211", "\u6211\u60f3", "\u4ec0\u4e48",
		"\u559c\u6b22", "\u8bb0\u5f97", "\u4e4b\u524d", "\u504f\u597d", "\u6253\u5f00", "\u5e94\u7528",
		"\u4e00\u4e0b", "\u600e\u4e48", "\u4eca\u5929", "\u5e2e\u5fd9", "\u53ef\u4ee5", "\u8fd9\u4e2a",
		"\u9700\u8981", "\u4f7f\u7528", "\u8f6c\u6587", "\u6211\u559c", "\u4f60\u8fd8",
		"\u8fd8\u8bb0", "\u7684\u662f", "\u53eb\u4ec0":
		return false
	}
	return len(term) > 1
}

// Topic aliases apply to memory retrieval only. They never create a memory
// or expand the text sent to a model. Keep generic verbs and preferences out.
var memoryTopic = func() map[string]string {
	topics := map[string]string{}
	for _, group := range [][]string{
		{"coffee", "\u5496\u5561"}, {"milk", "\u725b\u5976"}, {"breakfast", "\u65e9\u9910", "\u65e9\u996d"}, {"lunch", "\u5348\u9910", "\u5348\u996d"},
		{"cat", "cats", "kitten", "\u732b\u54aa", "\u5c0f\u732b", "\u53ea\u732b", "\u5bb6\u732b"}, {"dog", "dogs", "puppy", "\u5c0f\u72d7", "\u72d7\u72d7", "\u53ea\u72d7"},
		{"pet", "pets", "\u5ba0\u7269"}, {"tea", "\u8336\u53f6"}, {"taxi", "taxis", "cab", "\u6253\u8f66"},
		{"commute", "\u901a\u52e4"}, {"flight", "\u822a\u73ed"}, {"train", "\u706b\u8f66"}, {"budget", "\u9884\u7b97"},
		{"language", "\u8bed\u8a00"}, {"nickname", "\u6635\u79f0"}, {"address", "\u5730\u5740"},
	} {
		for _, word := range group {
			topics[word] = group[0]
		}
	}
	return topics
}()

func relevantTerms(tokens []string) map[string]bool {
	relevant := make(map[string]bool)
	for _, t := range tokens {
		if informative(t) {
			relevant[t] = true
		}
	}
	return relevant
}

func memoryTerm(term string) string {
	if topic := memoryTopic[term]; topic != "" {
		return topic
	}
	return term
}

func memoryTerms(words map[string]bool) map[string]bool {
	out := make(map[string]bool, len(words))
	for word := range words {
		out[memoryTerm(word)] = true
	}
	return out
}

// Evidence comes only from the supplied catalog, never from learned labels
// alone. In particular, a request for a memory cannot surface arbitrary facts.
func lexical(query string, termsInQuery map[string]bool, item Candidate) float64 {
	matches := make(map[string]bool)
	collect := func(normal string) {
		scanTerms(normal, func(term string) {
			if item.Kind == Memory {
				term = memoryTerm(term)
			}
			if termsInQuery[term] {
				matches[term] = true
			}
		})
	}
	if item.Kind != Memory {
		name := normalize(item.Name)
		if mentions(query, name) {
			return 1
		}
		collect(name)
		for _, example := range slices.Concat(item.SuggestFor, item.Examples) {
			cue := normalize(example)
			// A complete example is as strong as a name. Manual search
			// must also find new apps outside the training vocabulary.
			if query == cue {
				return 1
			}
			if mentions(query, cue) {
				return 0.97
			}
			collect(cue)
		}
		aliasScore := func(aliases []string) float64 {
			for _, cue := range aliases {
				if query == cue {
					return 1
				}
				if mentions(query, cue) {
					return 0.90
				}
				collect(cue)
			}
			return 0
		}
		var score float64
		switch item.Kind {
		case Skill:
			score = aliasScore(skillAliases[item.ID])
		case App:
			for _, action := range item.Actions {
				score = max(score, aliasScore(actionAliases[action]))
			}
		}
		if score != 0 {
			return score
		}
	}
	collect(normalize(item.Description))
	// Covering all content words is strong evidence. For a short saved
	// fact even a single topic can suffice, such as a pet or project name.
	if len(matches) > 0 && len(matches) == len(termsInQuery) && (item.Kind == Memory || len(matches) > 1) {
		return 1
	}
	switch n := len(matches); n {
	case 0:
		return 0
	case 1:
		if item.Kind == Memory {
			return 0.80
		}
		return 0.32
	default:
		return min(0.96, 0.72+0.05*float64(n))
	}
}

// A direct launch request can name a newly installed copy the classifier
// has never seen. Require a complete name at the start of the command.
func requestsCopy(text, name string) bool {
	name = normalize(name)
	if name == "" {
		return false
	}
	for _, verb := range []string{"open ", "launch ", "bring up ", "please open ", "please launch ", "please bring up ", "\u6253\u5f00", "\u542f\u52a8", "\u5e2e\u6211\u6253\u5f00", "\u7528"} {
		if rest, ok := strings.CutPrefix(text, verb); ok {
			rest = strings.TrimSpace(rest)
			return rest == name || strings.HasPrefix(rest, name+" ")
		}
	}
	return false
}

// Rank returns at most two candidates of each kind. Scores blend independent
// intent predictions with catalog evidence and are not confidence estimates.
// Optional semantic keys are "<kind>:<id>" and values are cosine similarities.
func (m *Model) Rank(query string, catalog []Candidate, semantic map[string]float64) []Match {
	return m.rank(query, catalog, semantic, false)
}

// SuppressesSuggestions reports an explicit "ordinary chat" correction, not
// an uncertain prediction. The composer also uses it for local task buttons.
func (m *Model) SuppressesSuggestions(query string) bool {
	labels, ok := m.corrections[normalize(query)]
	return ok && labels == (weights{})
}

// Suggest is the conservative, lexical-only mode for inline recommendations.
// It requires both a relevant item and support from the learned classifier.
func (m *Model) Suggest(query string, catalog []Candidate) []Match {
	matches := m.rank(query, catalog, nil, true)
	// A tie between two tools can be intentional when each is named in
	// its own request. Never disambiguate duplicate App copies this way.
	normalized := normalize(query)
	for _, separator := range []string{" and then ", " then ", " and ", "\u7136\u540e", "\u63a5\u7740", "\u518d\u5e2e\u6211"} {
		left, right, ok := strings.Cut(normalized, separator)
		if !ok || left == "" || right == "" {
			continue
		}
		if _, corrected := m.corrections[normalized]; corrected || negated(normalized) || discussesWording(query, normalized) {
			return matches
		}
		var skills []Candidate
		for _, item := range catalog {
			if item.Kind == Skill {
				skills = append(skills, item)
			}
		}
		a, b := m.rank(left, skills, nil, true), m.rank(right, skills, nil, true)
		if len(a) == 1 && len(b) == 1 && a[0].ID != b[0].ID {
			other := slices.DeleteFunc(matches, func(match Match) bool { return match.Kind == Skill })
			return append(other, a[0], b[0])
		}
		break
	}
	return matches
}

func (m *Model) rank(query string, catalog []Candidate, semantic map[string]float64, inline bool) []Match {
	normalized := normalize(query)
	labels, corrected := m.corrections[normalized]
	if !corrected && discussesWording(query, normalized) {
		return nil
	}
	query, declined := clauses(query, normalized)
	if query == "" {
		return nil
	}
	var excluded map[string]bool
	if declined != "" {
		semantic = nil
		excluded = relevantTerms(terms(declined))
	}
	tokens := terms(query)
	relevant := relevantTerms(tokens)
	if !corrected {
		labels = m.predict(append(tokens, ""))
	}
	var matches []Match
	var topics, excludedTopics map[string]bool
	for _, c := range catalog {
		index := slices.Index(kinds[:], c.Kind)
		if index < 0 || c.ID == "" || (corrected && labels[index] == 0) {
			continue
		}
		if !corrected && c.Kind == Skill && c.ID == "remove-background" && describesBackground(query) {
			continue
		}
		intent := labels[index]
		if c.Kind == App && !corrected {
			// A new domain can supply its own examples. Only complete, specific
			// requests bypass the classifier, never loose keyword matches.
			if requestsCopy(query, c.Name) || (len(relevant) >= 2 && declined == "" &&
				slices.ContainsFunc(c.SuggestFor, func(example string) bool { return normalize(example) == query })) {
				intent = 1
			}
		}
		if inline && intent < 0.40 {
			continue
		}
		words, unwanted := relevant, excluded
		if c.Kind == Memory {
			if topics == nil {
				topics = memoryTerms(relevant)
				if declined != "" {
					excludedTopics = memoryTerms(excluded)
				}
			}
			words, unwanted = topics, excludedTopics
		}
		if declined != "" && (declinesKind(declined, c.Kind) || lexical(declined, unwanted, c) >= 0.80) {
			continue
		}
		evidence := lexical(query, words, c)
		if corrected && evidence > 0 {
			evidence = max(0.80, evidence)
		}
		// Ignore weak or invalid cosines. Strong semantic matches can bridge
		// languages. Agreement with the lexical match adds a small boost.
		if semantic != nil {
			if similarity := semantic[string(c.Kind)+":"+c.ID]; similarity >= 0.65 && similarity <= 1.000001 {
				evidence = min(1, max(evidence, similarity/0.90)+0.1*min(evidence, similarity))
			}
		}
		// Full catalog evidence clears the cutoff on its own. A learned
		// label by itself never does, even with an explicit correction.
		score := 0.6*evidence + 0.4*intent
		// An explicit alias or name can support a short request. A looser
		// lexical match also needs a stronger intent signal.
		if inline && (evidence < 0.80 || (evidence < 0.90 && intent < 0.50)) {
			continue
		}
		if score >= 0.60 {
			matches = append(matches, Match{c.Kind, c.ID, score})
		}
	}
	slices.SortFunc(matches, func(a, b Match) int {
		return cmp.Or(cmp.Compare(b.Score, a.Score), cmp.Compare(a.Kind, b.Kind), cmp.Compare(a.ID, b.ID))
	})
	// Inline tools must have a clear winner. All equally strong App
	// matches belong in the chooser, even if more than two copies tie.
	var bestApp, bestSkill float64
	var tiedSkills bool
	if inline {
		for _, match := range matches {
			switch match.Kind {
			case App:
				bestApp = max(bestApp, match.Score)
			case Skill:
				if bestSkill == 0 {
					bestSkill = match.Score
				} else if bestSkill == match.Score {
					tiedSkills = true
				}
			}
		}
	}
	counts := map[Kind]int{}
	top := matches[:0]
	for _, match := range matches {
		if inline && match.Kind == App {
			if match.Score == bestApp {
				top = append(top, match)
			}
			continue
		}
		if inline && match.Kind == Skill && (counts[Skill] != 0 || tiedSkills) {
			continue
		}
		if counts[match.Kind] < 2 {
			top = append(top, match)
			counts[match.Kind]++
		}
	}
	return top
}
