package intent

import (
	"regexp"
	"strings"
	"unicode/utf8"
)

var (
	memoryBreak    = regexp.MustCompile("\\.(?:\\s+|$)|[!;\u3002\uff01\uff1b\\r\\n]+")
	memoryRemember = regexp.MustCompile("(?i)^(?:(?:please )?remember\\b(?: (?:that|this)\\b)?|(?:\u8bf7|\u8acb)?(?:\u5e2e\u6211|\u5e6b\u6211)?(?:\u8bb0\u4f4f|" +
		"\u8a18\u4f4f|\u8bb0\u4e00\u4e0b|\u8a18\u4e00\u4e0b)|" +
		"\u899a\u3048\u3066\u304a\u3044\u3066(?:\u304f\u3060\u3055\u3044)?)[\\s,:\uff0c\uff1a]*")
	memoryRememberSuffix = regexp.MustCompile("\u3068\u899a\u3048\u3066\u304a\u3044\u3066(?:\u304f\u3060\u3055\u3044)?$")

	// Require a first-person statement unless the author explicitly requests
	// a memory. Keep the full sentence so qualifiers and context survive.
	memoryDeclaration = regexp.MustCompile(`(?i)^(?:` +
		`i (?:usually |normally |always |often |mostly )?(?:prefer|like|love|enjoy|use|speak|work (?:as|on|in)|code in|write in) .+|` +
		"i(?: am|['\u2019]m) an? .+|my (?:favou?rite|preferred|usual) .+ (?:is|are) .+|my name is .+|" +
		"\u6211(?:\u5e73\u65f6|\u5e73\u6642|\u4e00\u822c|\u901a\u5e38|\u7ecf\u5e38|\u5e38\u5e38|\u4e00\u76f4|\u4e3b\u8981|\u6700|" +
		"\u66f4)?(?:\u559c\u6b22|\u559c\u6b61|\u504f\u597d|\u4e60\u60ef|\u7fd2\u6163|\u7231\u7528|\u5e38\u7528|\u4f7f\u7528|" +
		"\u7528|\u64c5\u957f|\u53eb|\u662f).+|" +
		"\u6211\u7684.+(?:\u662f|\u53eb).+|\u79c1(?:\u306f|\u306e).+(?:\u304c\u597d\u304d|\u3092\u4f7f\u3063\u3066\u3044\u307e\u3059|\u3092\u4f7f\u3044\u307e\u3059|\u3067\u3059))$")
	memoryFact = regexp.MustCompile("(?i)(?: (?:is|are|uses?|prefers?|has|runs on) .+|.(?:\u662f|\u7528|\u53eb|\u7231|\u559c\u6b22|\u504f\u597d|\u540d\u4e3a|" +
		"\u304c\u597d\u304d|\u3067\u3059|\u3092\u4f7f\u3046))")

	// Reject the whole draft when authorship or consent is unclear.
	// Sensitive content can still escape these checks and requires review.
	memoryAmbiguous = regexp.MustCompile("(?i)(?:[?\uff1f\"\u201c\u201d\u2018\u300c\u300d\u300e\u300f<>\\x60\\x00]|(?:^|\\s)'|['\u2019](?:\\s|$)|" +
		"\\b(?:don['\u2019]?t|do not|not to be|never|forget|ignore|disregard|translate|summari[sz]e|forwarded|fwd|quoted|help me|(?:can|could|would|will) you)\\b|" +
		"\u4e0d\u8981|\u522b\u8bb0|\u5225\u8a18|\u4e0d\u8bb0|\u4e0d\u7528\u8bb0|\u522b\u4fdd\u5b58|\u4e0d\u4fdd\u5b58|" +
		"\u5fd8\u6389|\u5fd8\u8bb0|\u5ffd\u7565|\u8f6c\u53d1|\u5f15\u7528|\u7ffb\u8bd1|\u4ec0\u4e48|\u5982\u4f55|\u600e\u4e48|" +
		"\u662f\u4e0d\u662f|\u662f\u5426|\u591a\u5c11|[\u5417\u5462\u55ce\u8c01\u54ea]|\u306a\u3044\u3067|\u5fd8\u308c\u3066|" +
		"\u3067\u3059\u304b|\u307e\u3059\u304b|\u3067\u3057\u3087\u3046\u304b)")
	memoryTask = regexp.MustCompile(`(?i)(?:^(?:to|me to|this|that|it)\b|\b(?:please|remind me|you to)\b|` +
		`(?:^|,\s*| and )(?:open|delete|send|create|write|make|generate|show|find|run|call|tell)\b|` +
		"\u5e2e\u6211|\u5e6b\u6211|\u8bf7|\u8acb|\u7ed9\u6211|\u63d0\u9192\u6211|\u544a\u8bc9\u6211|\u6253\u5f00|\u5220\u9664|\u751f\u6210|\u53d1\u9001|\u304f\u3060\u3055\u3044)")
	memorySensitive = regexp.MustCompile("(?i)(?:[@\uff20=]|://|[a-z0-9_-]{24,}|(?:\\pN[ +().-]*){4}|" +
		`\b(?:sk|pk|ghp)[_-]|\b\d+ (?:[a-z]+ ){1,4}(?:street|st|avenue|ave|road|rd|drive|dr|lane|ln|way|boulevard|blvd)\b|` +
		`\b(?:pass(?:word|code|phrase)|pwd|key|api[ _-]?(?:key|token)|token|secret|private|confidential|passkey|pin|otp|credential|auth|ssn|passport|account|bank|card|address|phone|mobile|email|live at|live in|birthday|diagnos\w*|medical|health)\b|` +
		"\u9690\u79c1|\u4fdd\u5bc6|\u5bc6\u7801|\u5bc6\u78bc|\u5bc6\u94a5|\u79d8\u94a5|\u53e3\u4ee4|\u9a8c\u8bc1\u7801|" +
		"\u4ee4\u724c|\u90ae\u7bb1|\u90ae\u4ef6|\u7535\u8bdd|\u624b\u673a|\u53f7\u7801|\u5730\u5740|\u4f4f\u5740|\u4f4f\u5728|" +
		"\u6211\u5bb6\u5728|\\pN+\u53f7|\u8eab\u4efd\u8bc1|\u8d26\u53f7|\u8d26\u6237|\u94f6\u884c|\u4fe1\u7528\u5361|\u751f\u65e5|" +
		"\u75c5|\u8bca\u65ad|" +
		"\u96fb\u8a71|\u4f4f\u6240|\u30e1\u30fc\u30eb|\u30d1\u30b9\u30ef\u30fc\u30c9|\u6697\u8a3c|\u53e3\u5ea7|\u4f4f\u3093\u3067|\u8a3a\u65ad)")
)

func memoryKey(text string) string {
	return strings.ToLower(strings.Join(strings.Fields(strings.TrimRight(strings.TrimSpace(text), ".!\u3002\uff01")), " "))
}

// MemoryCandidates proposes at most three facts for manual review. It reads
// only the draft and the memories already visible in the current scope.
func MemoryCandidates(text string, existing []string) []string {
	out := []string{}
	if !utf8.ValidString(text) || utf8.RuneCountInString(text) > 512 || memoryAmbiguous.MatchString(text) || memorySensitive.MatchString(text) {
		return out
	}
	seen := make(map[string]bool, len(existing)+3)
	for _, entry := range existing {
		seen[memoryKey(entry)] = true
	}
	for _, part := range memoryBreak.Split(text, -1) {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		fact := strings.TrimSpace(memoryRememberSuffix.ReplaceAllString(memoryRemember.ReplaceAllString(part, ""), ""))
		length := utf8.RuneCountInString(fact)
		explicit := fact != part && memoryFact.MatchString(fact)
		if length < 3 || length > 180 || memoryTask.MatchString(fact) || (!explicit && !memoryDeclaration.MatchString(fact)) {
			// A command, heading or pasted block can change who authored the
			// following lines. Do not mine individual lines from such drafts.
			return []string{}
		}
		if key := memoryKey(fact); !seen[key] && len(out) < 3 {
			out = append(out, fact)
			seen[key] = true
		}
	}
	return out
}
