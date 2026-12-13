//go:build darwin && cgo

package chat

import "testing"

func TestSuggestApps(t *testing.T) {
	panels := [][]string{
		{"Turn a passage into an explorable mind map. Trace each idea to its source and bring a branch into Chat."},
		{"Build a grocery list for dinner recipes."},
		{"\u628a\u8fd9\u6bb5\u4f1a\u8bae\u8bb0\u5f55\u6574\u7406\u6210\u601d\u7ef4\u5bfc\u56fe"},
	}
	for _, tc := range []struct {
		input string
		want  int
	}{
		{"Turn this passage into a mind map.", 0},
		{"Make a grocery shopping list for these recipes.", 1},
		{"\u628a\u4f1a\u8bae\u8bb0\u5f55\u505a\u6210\u601d\u7ef4\u5bfc\u56fe", 2},
		{"When will the book fair open?", -1},
	} {
		got := SuggestApps(tc.input, panels)
		best := -1
		min := 2.0
		for _, m := range got {
			if m.Distance < min {
				min = m.Distance
				best = m.Panel
			}
		}
		if best != tc.want {
			t.Errorf("got matches %v, want panel %d", got, tc.want)
		}
	}
}

func TestSuggestAppsMatchesParaphrasesWithoutLexicalEvidence(t *testing.T) {
	for _, tc := range []struct{ request, example string }{
		{"Make a workout plan.", "Make a training schedule."},
		{"Build a shopping list for dinner.", "Build a grocery checklist for dinner."},
	} {
		panels := [][]string{{tc.example}}
		if distance := appOutputDistance(requestedAppTerms(tc.request), panels[0]); distance >= 0 {
			t.Fatalf("expected paraphrase %q to require the native matcher", tc.request)
		}
		if matches := SuggestApps(tc.request, panels); len(matches) != 1 || matches[0].Panel != 0 {
			t.Errorf("native paraphrase %q did not match %q", tc.request, tc.example)
		}
	}
}
