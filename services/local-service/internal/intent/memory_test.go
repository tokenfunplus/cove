package intent

import (
	"slices"
	"strings"
	"testing"
)

func TestMemoryCandidates(t *testing.T) {
	for _, tc := range []struct {
		draft string
		want  []string
	}{
		{"I prefer concise answers.", []string{"I prefer concise answers"}},
		{"Please remember that our backend uses Go.", []string{"our backend uses Go"}},
		{"I usually use Node.js for scripts.", []string{"I usually use Node.js for scripts"}},
		{"I'm a software engineer. I love tea!", []string{"I'm a software engineer", "I love tea"}},
		{"\u6211\u5e73\u65f6\u559c\u6b22\u7528 Go \u5199\u540e\u7aef\uff0cReact \u5199\u524d\u7aef\u3002", []string{"\u6211\u5e73\u65f6\u559c\u6b22\u7528 Go \u5199\u540e\u7aef\uff0cReact \u5199\u524d\u7aef"}},
		{"\u8bf7\u8bb0\u4f4f\uff1a\u540e\u7aef\u7528 Go\u3002\u6211\u7684\u732b\u53eb\u5c0f\u6a58\u3002", []string{"\u540e\u7aef\u7528 Go", "\u6211\u7684\u732b\u53eb\u5c0f\u6a58"}},
		{"\u6211\u559c\u6b22\u7b80\u6d01\u7684\u56de\u7b54\u3002", []string{"\u6211\u559c\u6b22\u7b80\u6d01\u7684\u56de\u7b54"}},
		{"\u79c1\u306f\u30b3\u30fc\u30d2\u30fc\u304c\u597d\u304d\u3067\u3059\u3002", []string{"\u79c1\u306f\u30b3\u30fc\u30d2\u30fc\u304c\u597d\u304d\u3067\u3059"}},
		{"\u79c1\u306f\u65e5\u672c\u8a9e\u3092\u4f7f\u3044\u307e\u3059\u3068\u899a\u3048\u3066\u304a\u3044\u3066\u304f\u3060\u3055\u3044\u3002", []string{"\u79c1\u306f\u65e5\u672c\u8a9e\u3092\u4f7f\u3044\u307e\u3059"}},
	} {
		if got := MemoryCandidates(tc.draft, nil); !slices.Equal(got, tc.want) {
			t.Errorf("got %q, want %q", got, tc.want)
		}
	}
}

func TestMemoryCandidatesSkipDuplicatesAndLimitReview(t *testing.T) {
	const draft = "I prefer green tea. \u6211\u559c\u6b22\u5496\u5561\u3002I use Go. Remember that I use Go!\nI speak English. I love hiking. I enjoy jazz."
	got := MemoryCandidates(draft, []string{"i prefer  GREEN tea!", "\u6211\u559c\u6b22\u5496\u5561"})
	if !slices.Equal(got, []string{"I use Go", "I speak English", "I love hiking"}) {
		t.Fatalf("unexpected review list: %q", got)
	}
}

func TestMemoryCandidatesIgnoreAmbiguousAndSensitiveDrafts(t *testing.T) {
	for i, draft := range []string{
		"", "Remember this", "Open my calendar", "Remember to send this tomorrow.",
		"I like tea, keep this private.", "I prefer tea, not to be remembered.",
		"I like tea, can you recommend a cafe", "I like tea. Don't remember it.",
		"Do I like tea?", "I like tea?", "Don't remember that I work as a chef",
		"Translate this:\nI prefer tea.", "Forwarded message:\nI like tea.", "Alex said: I like tea.",
		"> I prefer tea.", "\"I prefer tea\"", "I prefer tea.\n```\nI love tennis\n```",
		"I use an API key for this.", "Remember that my password is example",
		"Remember that my address is 10 Example Street", "I live at 100 Example Avenue.",
		"Remember that our office is at 10 Example Street.", "I use test@example.invalid", "I use +1 (555) 010-0000", "I use abcdefghijklmnopqrstuvwxyz",
		"I use " + strings.Repeat("x ", 100), strings.Repeat(" ", 513) + "I like coffee.",
		"\u8bf7\u8bb0\u4f4f\u6211\u7684\u624b\u673a\u53f7\u662f\uff11\uff13\uff18\uff10\uff10\uff10\uff10\uff10\uff10\uff10\uff10\u3002",
		"\u6211\u7684\u8eab\u4efd\u8bc1\u53f7\u7801\u662f\u6d4b\u8bd5\u3002",
		"\u6211\u7684\u4f4f\u5740\u662f\u6d4b\u8bd5\u8def\u3002",
		"\u6211\u7684\u5bc6\u94a5\u662f\u793a\u4f8b\u3002",
		"\u6211\u559c\u6b22\u5496\u5561\u5417\uff1f",
		"\u4e0d\u8981\u8bb0\u4f4f\u6211\u559c\u6b22\u5496\u5561\u3002",
		"\u6211\u559c\u6b22\u5496\u5561\uff0c\u4f46\u522b\u8bb0\u4f4f\u3002",
		"\u6211\u559c\u6b22\u5496\u5561\uff0c\u5e2e\u6211\u70b9\u4e00\u676f\u3002",
		"\u8bf7\u7ffb\u8bd1\uff1a\u6211\u559c\u6b22\u559d\u8336\u3002",
		"\u4ed6\u8bf4\uff1a\u201c\u6211\u559c\u6b22\u559d\u8336\u3002\u201d",
		"\u8bb0\u4f4f\u6253\u5f00\u65e5\u5386\u3002",
		"\u79c1\u306f\u732b\u304c\u597d\u304d\u3067\u3059\u304b\u3002",
		"\u79c1\u306e\u4f4f\u6240\u306f\u6771\u4eac\u3067\u3059\u3002",
	} {
		if got := MemoryCandidates(draft, nil); got == nil || len(got) != 0 {
			t.Errorf("case %d must yield an empty review list", i)
		}
	}
}
