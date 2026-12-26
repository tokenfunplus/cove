package chat

import (
	"cmp"
	"slices"
	"testing"
)

func TestInstalledAppIntent(t *testing.T) {
	// Independent manifests, including conversions that take another panel's output as input.
	panels := [][]string{
		{"Turn a passage into an explorable mind map. Trace each idea to its source and bring a branch into Chat."},
		{"Create flashcards from study notes."},
		{"Build a project timeline from milestones."},
		{"Organize billable items. Create an invoice from the selected entries."},
		{"Plan a budget and track expenses."},
	}
	for _, tc := range []struct {
		request string
		panel   int
	}{
		{"Create a mind map of these meeting notes.", 0},
		{"Can you make a mind map from this text?", 0},
		{"\u5e2e\u6211\u628a\u8fd9\u6bb5\u4f1a\u8bae\u8bb0\u5f55\u6574\u7406\u6210\u601d\u7ef4\u5bfc\u56fe\u3002", 0},
		{"\u8bf7\u628a\u4e0b\u9762\u8fd9\u6bb5\u6750\u6599\u505a\u6210\u4e00\u5f20\u601d\u7ef4\u5bfc\u56fe\u3002", 0},
		{"\u80fd\u5e2e\u6211\u753b\u4e00\u5f20\u601d\u7ef4\u5bfc\u56fe\u5417\uff1f", 0},
		{"\u628a\u8fd9\u4e9b\u7b14\u8bb0\u753b\u6210\u8111\u56fe\u3002", 0},
		{"\u8acb\u5e6b\u6211\u756b\u4e00\u5f35\u5fc3\u667a\u5716\u3002", 0},
		{"Make a mind map without using any apps.", -1},
		{"Can you please put together a simple timeline for these events?", 2},
		{"Make flashcards, not a mind map.", 1},
		{"Create flashcards from the text I asked you to translate.", 1},
		{"Turn the notes I asked you to explain into flashcards.", 1},
		{"Please translate these flashcards into English.", -1},
		{"\u628a\u7ffb\u8bd1\u8fc7\u7684\u7b14\u8bb0\u505a\u6210\u95ea\u5361", 1},
		{"I could use a timeline of these milestones.", 2},
		{"Map out these ideas visually.", 0},
		{"How can I make a mind map from these notes?", 0},
		{"Can you explain how an invoice works?", -1},
		{"Please create a timeline instead of a budget.", 2},
		{"\u8bf7\u628a\u672f\u8bed\u505a\u6210\u95ea\u5361\uff0c\u4e0d\u7528\u753b\u601d\u7ef4\u5bfc\u56fe\u3002", 1},
		{"\u53ea\u60f3\u77e5\u9053\u4ec0\u4e48\u662f\u65f6\u95f4\u7ebf\u3002", -1},
		{"\u5e2e\u6211\u786e\u8ba4\u4e66\u5c55\u7684\u5f00\u95e8\u65f6\u95f4\u3002", -1},
		{"What is a mind map?", -1},
		{"Do not turn this passage into a mind map.", -1},
		{"Don't turn this passage into a mind map.", -1},
		{"\u4e0d\u7528\u753b\u601d\u7ef4\u5bfc\u56fe\uff0c\u76f4\u63a5\u7528\u4e00\u53e5\u8bdd\u603b\u7ed3\u3002", -1},
		{"\u8bf7\u89e3\u91ca\u4ec0\u4e48\u662f\u601d\u7ef4\u5bfc\u56fe\u3002", -1},
		{"When does the book fair open?", -1},
		{"Which room are we meeting in?", -1},
		{"Create flashcards from my mind map.", 1},
		{"Create flashcards from notes organized as a mind map.", 1},
		{"Make flashcards from notes converted into a timeline.", 1},
		{"Turn notes from our meeting into flashcards.", 1},
		{"Turn notes into flashcards from topics organized as a mind map.", 1},
		{"\u8bf7\u628a\u8fd9\u4e9b\u672f\u8bed\u505a\u6210\u95ea\u5361\u3002", 1},
		{"Make a timeline from these events.", 2},
		{"\u5e2e\u6211\u628a\u9879\u76ee\u91cc\u7a0b\u7891\u6574\u7406\u6210\u65f6\u95f4\u7ebf\u3002", 2},
		{"Turn these flashcards into an invoice.", 3},
		{"\u8bf7\u7528\u8fd9\u4e9b\u6761\u76ee\u5f00\u4e00\u5f20\u53d1\u7968\u3002", 3},
		{"\u5e2e\u6211\u7f16\u4e00\u4efd\u9884\u7b97\u3002", 4},
		{"Make a budget from these receipts.", 4},
		{"What is an invoice?", -1},
		{"\u80fd\u5e2e\u6211\u89e3\u91ca\u4e00\u4e0b\u4ec0\u4e48\u662f\u9884\u7b97\u5417\uff1f", -1},
	} {
		t.Run(tc.request, func(t *testing.T) {
			matches := SuggestApps(tc.request, panels)
			if tc.panel < 0 {
				if len(matches) != 0 {
					t.Fatalf("unexpected suggestions: %v", matches)
				}
				return
			}
			if len(matches) == 0 {
				t.Fatal("missing suggestion")
			}
			best := slices.MinFunc(matches, func(a, b AppMatch) int { return cmp.Compare(a.Distance, b.Distance) })
			if best.Panel != tc.panel {
				t.Fatalf("wanted panel %d, got %v", tc.panel, matches)
			}
			for _, match := range matches {
				if match.Distance <= best.Distance+0.06 && match.Panel != tc.panel {
					t.Fatalf("unrelated copy would appear in chooser: %v", matches)
				}
			}
		})
	}
}

func TestAppIntentIncludesIndependentPanelsForSameOutput(t *testing.T) {
	panels := [][]string{{"Arrange deadlines on a project timeline."}, {"Create a timeline from events."}, {"Create flashcards from a timeline."}}
	matches := SuggestApps("Create a timeline from the meeting notes.", panels)
	var choices []int
	for _, match := range matches {
		if match.Distance <= 0.085 {
			choices = append(choices, match.Panel)
		}
	}
	if !slices.Equal(choices, []int{0, 1}) {
		t.Fatalf("timeline chooser includes the wrong copies: %v", matches)
	}
}

func TestPanelEvidenceDoesNotPromoteOrdinaryChat(t *testing.T) {
	for _, text := range []string{
		"Explain this week's itinerary.", "Translate a sentence about the museum.",
		"\u6211\u4eca\u5929\u6709\u70b9\u7d2f\uff0c\u60f3\u968f\u4fbf\u804a\u804a\u3002",
		"\u8bf7\u89e3\u91ca\u4e00\u4e0b\u4e8c\u7ef4\u7801\u7684\u539f\u7406\u3002",
	} {
		// Even an identical author-supplied example cannot override quiet intent.
		if got := SuggestApps(text, [][]string{{text}}); len(got) > 0 {
			t.Errorf("unexpected panel for %q: %v", text, got)
		}
	}
}

func TestPanelEvidenceKeepsTheSubjectOfATranslatedRequest(t *testing.T) {
	panels := [][]string{
		{"Plan an event on my calendar."},
		{"Plan my reading for this week."},
		{"Plan an itinerary for a trip."},
	}
	matches := SuggestApps("\u5e2e\u6211\u5b89\u6392\u672c\u5468\u7684\u9605\u8bfb\u8ba1\u5212\u3002", panels)
	if len(matches) != 1 || matches[0].Panel != 1 {
		t.Fatalf("lost subject in broad plan matches: %v", matches)
	}
}

func TestPanelEvidenceNeedsDistinctCompoundsAndARequest(t *testing.T) {
	terms := []appTerm{{"a", "alpha"}, {"a", "alpha"}, {"b", "beta"}}
	if corroboratesPanel("ab", terms, "ab", false) ||
		corroboratesPanel("ab, why?", terms, "ab, when?", false) ||
		corroboratesPanel("aa, when?", terms[:2], "aa, when?", false) ||
		!corroboratesPanel("ab, when?", terms, "a b, when?", false) {
		t.Fatal("weak semantic paraphrase or mismatched question")
	}
}

func TestPanelInstructionAfterContext(t *testing.T) {
	panels := [][]string{
		{"Create a weekly schedule. Plan 2 reading sessions."},
		{"\u5e2e\u6211\u5236\u5b9a\u5b66\u4e60\u8ba1\u5212\uff0c\u6309\u6211\u7684\u8fdb\u5ea6\u5b89\u6392\u4e24\u8282\u8bfe\u3002"},
		{"Make flashcards for my course."},
	}
	for _, tc := range []struct {
		query string
		panel int
	}{
		{"I have 3 books and 40 minutes. Plan 4 reading sessions, starting tomorrow.", 0},
		{"\u4e0a\u5468\u5b8c\u6210\u4e863\u7ae0\u3002\u4eca\u5929\u6709\u7a7a\uff0c\u6309\u6211\u7684\u8fdb\u5ea6\u5b89\u63923\u8282\u8bfe\uff0c60\u5206\u949f\u3002", 1},
		{"I have 3 books and 40 minutes.", -1},
		{"I have 3 books. Plan 4 reading sessions without using any apps.", -1},
		{"I have 3 books. Explain how I could plan 4 reading sessions.", -1},
		{"Do not plan 2 reading sessions.", -1},
	} {
		matches := SuggestApps(tc.query, panels)
		if tc.panel < 0 && len(matches) != 0 || tc.panel >= 0 && (len(matches) != 1 || matches[0].Panel != tc.panel) {
			t.Errorf("request %q got %v, want panel %d", tc.query, matches, tc.panel)
		}
	}
}

func TestPanelQuestionRequiresMatchingInputs(t *testing.T) {
	panels := [][]string{{"\u5b66\u4e60\u7269\u7406\u548c\u6570\u5b66\uff0c\u600e\u4e48\u5b89\u6392\uff1f"}}
	matches := SuggestApps("\u7269\u74062\u5c0f\u65f6\u3001\u6570\u5b663\u5c0f\u65f6\uff0c\u600e\u4e48\u5b89\u6392\uff1f", panels)
	if len(matches) != 1 || matches[0].Distance > 0.06 {
		t.Errorf("missed precise subject and question: %v", matches)
	}
	if got := SuggestApps("\u6e38\u6cf3\u548c\u8dd1\u6b65\uff0c\u600e\u4e48\u5b89\u6392\uff1f", panels); len(got) != 0 {
		t.Fatal("a matching question must not overshadow unrelated subjects")
	}
}

func TestPanelOperationAfterIntentLead(t *testing.T) {
	panels := [][]string{{"Translate text into English."}, {"Create flashcards from study notes."}, {"I want to just chat."}}
	for _, query := range []string{
		"I want to just chat.",
		"I'd like you to please just chat.",
		"I want you to translate this sentence into English.",
		"I need to translate this into English.",
		"I'd like you to please translate this into English.",
		"I want you to just translate the study notes into English.",
		"I want you to explain how to turn notes into flashcards.",
	} {
		if !quietPanelRequest(query) || len(SuggestApps(query, panels)) != 0 {
			t.Errorf("expected a conversational request: %q", query)
		}
	}
	for _, query := range []string{
		"Create flashcards from the text I asked you to translate.",
		"I need you to turn the text I asked you to translate into flashcards.",
		"I need you to turn notes from my study group into flashcards.",
	} {
		if terms := requestedAppTerms(query); len(terms) != 1 || terms[0][0] != "flashcard" {
			t.Errorf("expected the output to drive ranking for %q, got %v", query, terms)
		}
		if got := SuggestApps(query, panels); len(got) != 1 || got[0].Panel != 1 {
			t.Errorf("lost the requested conversion for %q: %v", query, got)
		}
	}
}
