package intent

import (
	intent "github.com/tokenfunplus/cove-intent"
	"math"
	"slices"
	"testing"
)

// Exercise the same public API and bundled artifact that ship with Cove.
type Candidate = intent.Candidate
type Example = intent.Example
type Kind = intent.Kind
type Match = intent.Match

const (
	Skill  = intent.Skill
	App    = intent.App
	Memory = intent.Memory
)

func testModel(examples []Example) *intent.Model { return intent.Bundled().WithCorrections(examples) }

var catalog = []Candidate{
	{Kind: Skill, ID: "ocr", Name: "Extract text", Description: "Read text from an image or PDF on this Mac.", Examples: []string{"scan receipt", "OCR screenshot"}},
	{Kind: Skill, ID: "transcribe", Name: "Transcribe audio", Description: "Convert a recording or a voice memo to text."},
	{Kind: Skill, ID: "remove-background", Name: "Remove background", Description: "Cut out the subject of a photo and save a transparent PNG."},
	{Kind: Skill, ID: "search-documents", Name: "Search local documents", Description: "Choose library documents and find relevant passages."},
	{Kind: Skill, ID: "generate-image", Name: "Generate an image", Description: "Choose a local image model to draw a picture from a prompt."},
	{Kind: App, ID: "account", Name: "Work expenses", Actions: []string{"receipt.add"}, Description: "Review receipts and expenses", Examples: []string{"Receipt Ledger", "receipt-ledger"}},
	{Kind: App, ID: "math", Name: "Calca", Actions: []string{"sheets.prepare"}, Description: "Turn a description into editable calculations, compare up to three plans."},
	{Kind: App, ID: "cards", Name: "Japanese Review Book", Actions: []string{"review.addQuestion"}},
	{Kind: App, ID: "park", Name: "Tree House", Description: "Plan hikes in the mountains", Examples: []string{"trail map", "my trail planner"}},
	{Kind: Memory, ID: "coffee", Name: "Saved memory", Description: "I usually drink coffee with oat milk."},
	{Kind: Memory, ID: "taxi", Name: "Saved memory", Description: "\u6253\u8f66\u8d39\u5f52\u5165\u4ea4\u901a\u7c7b"},
	{Kind: Memory, ID: "pet", Name: "Saved memory", Description: "\u6211\u7684\u732b\u54aa\u53eb\u5c0f\u6a58\u3002"},
}

func TestRankHeldOutPrompts(t *testing.T) {
	model := testModel(nil)
	for _, tc := range []struct {
		query string
		want  []string
	}{
		{"Please transcribe this voice memo", []string{"transcribe"}},
		{"Remove the background from the photo", []string{"remove-background"}},
		{"Can you draw a penguin?", []string{"generate-image"}},
		{"Search my documents for a rental agreement", []string{"search-documents"}},
		{"Extract the text in the photo", []string{"ocr"}},
		{"\u4ece\u622a\u56fe\u91cc\u8bc6\u522b\u6587\u5b57", []string{"ocr"}},
		{"\u628a\u5f55\u97f3\u8f6c\u6210\u6587\u672c", []string{"transcribe"}},
		{"\u5e2e\u6211\u628a\u7167\u7247\u80cc\u666f\u53bb\u6389\uff0c\u53ef\u4ee5\u62a0\u56fe\u5417", []string{"remove-background"}},
		{"\u8bf7\u753b\u4e00\u5e45\u5c71\u6c34\u753b", []string{"generate-image"}},
		{"\u5728\u6587\u6863\u5e93\u627e\u4e00\u4efd\u5408\u540c", []string{"search-documents"}},
		{"\u7b97\u4e00\u4e0b\u4e24\u79cd\u65b9\u6848\u7684\u8d39\u7528", []string{"math"}},
		{"\u6253\u5f00\u65e5\u8bed\u590d\u4e60", []string{"cards"}},
		{"\u522b\u5fd8\u4e86\u5e2e\u6211\u8bb0\u4e00\u7b14\u79df\u8f66\u8d39\u7528", []string{"account"}},
		{"show the trail map", []string{"park"}},
		{"open the Tree House app", []string{"park"}},
		{"coffee?", []string{"coffee"}},
		{"oat milk", []string{"coffee"}},
		{"\u6211\u60f3\u7528OCR", []string{"ocr"}},
		{"\u6211\u7684\u732b\u54aa\u53eb\u4ec0\u4e48", []string{"pet"}},
		{"OCR this receipt and log the expense", []string{"ocr", "account"}},
		{"\u5148\u63d0\u53d6\u5c0f\u7968\u6587\u5b57\uff0c\u7136\u540e\u5e2e\u6211\u8bb0\u8d26", []string{"ocr", "account"}},
		{"\u53ea\u63d0\u53d6\u8fd9\u5f20\u5c0f\u7968\u4e0a\u7684\u6587\u5b57\uff0c\u4e0d\u8981\u8bb0\u8d26\u3002", []string{"ocr"}},
		{"\u8bc6\u522b\u8fd9\u5f20\u6253\u8f66\u5c0f\u7968\u7684\u91d1\u989d\uff0c\u6309\u6211\u5e38\u7528\u7684\u5206\u7c7b\u8bb0\u8d26\u3002", []string{"account", "ocr", "taxi"}},
		{"\u6211\u60f3\u8981\u8bb0\u8d26", []string{"account"}},
		{"Don't open Receipt Ledger, just OCR this receipt", []string{"ocr"}},
		{"OCR this receipt but don't open the app", []string{"ocr"}},
		{"hello, how was your day?", nil},
		{"saved memory", nil},
		{"\u4eca\u5929\u5929\u6c14\u5982\u4f55", nil},
		{"Don't open Tree House", nil},
		{"\u4e0d\u8981\u4f7f\u7528 OCR", nil},
		{"Explain how OCR works", nil},
		{"\u4e3a\u4ec0\u4e48\u6709\u4eba\u559c\u6b22\u8bb0\u8d26", nil},
		{"What is an audio transcription?", nil},
		{"Write me a story about a tree", nil},
		{"What is my bicycle's color?", nil},
	} {
		t.Run(tc.query, func(t *testing.T) {
			matches := model.Rank(tc.query, catalog, nil)
			var got []string
			for _, m := range matches {
				got = append(got, m.ID)
			}
			slices.Sort(got)
			slices.Sort(tc.want)
			if !slices.Equal(got, tc.want) {
				t.Errorf("got %v, want %v", matches, tc.want)
			}
		})
	}
}

func TestTrainCorrections(t *testing.T) {
	const query = "OCR this receipt"
	model := testModel([]Example{{Text: query}, {Text: query, Kinds: []Kind{App}}})
	if got := model.Rank("ocr this receipt!", catalog, nil); len(got) != 1 || got[0].ID != "account" {
		t.Fatalf("latest correction ignored: %v", got)
	}
	if got := testModel([]Example{{Text: query}}).Rank(query, catalog, map[string]float64{"skill:ocr": 1}); len(got) != 0 {
		t.Fatalf("negative correction ignored: %v", got)
	}
	if got := testModel([]Example{{Text: "windmill", Kinds: []Kind{Memory}}}).Rank("windmill", catalog, nil); len(got) != 0 {
		t.Fatalf("suggested an unrelated memory: %v", got)
	}
	if got := testModel(nil).Rank(query, catalog, nil); len(got) != 2 {
		t.Fatalf("reset did not restore both kinds: %v", got)
	}
}

func TestSemanticScores(t *testing.T) {
	scores := map[string]float64{"memory:coffee": .95, "memory:pet": .12, "app:park": math.NaN(), "app:math": math.Inf(1), "skill:cards": 1, "app:account": .49}
	got := testModel(nil).Rank("weekday beverage", catalog, scores)
	if len(got) != 1 || got[0].ID != "coffee" {
		t.Fatalf("unexpected semantic matches: %v", got)
	}
	if got := testModel(nil).Rank("Don't show my preferences", catalog, scores); len(got) != 0 {
		t.Fatalf("negation ignored: %v", got)
	}
	if got := testModel(nil).Rank("Transcribe this, don't recall my settings", catalog, scores); len(got) != 1 || got[0].ID != "transcribe" {
		t.Fatalf("negative clause leaked into semantic scores: %v", got)
	}
}

func TestCorrectionGeneralizesToRelatedQuery(t *testing.T) {
	options := []Candidate{{Kind: App, ID: "moon", Name: "Night Sky", Description: "Count lunar cycles and track phases."}}
	const query = "lunar phases calendar"
	if got := testModel(nil).Rank(query, options, nil); len(got) != 0 {
		t.Fatalf("expected weak match before teaching: %v", got)
	}
	trained := testModel([]Example{{Text: "lunar phases monthly", Kinds: []Kind{App}}})
	if got := trained.Rank(query, options, nil); len(got) != 1 || got[0].ID != "moon" {
		t.Fatalf("related prompt was not learned: %v", got)
	}
}

func TestRankBoundsAndStableOrder(t *testing.T) {
	var items []Candidate
	for _, k := range []Kind{Skill, App, Memory} {
		for _, id := range []string{"a", "b", "c"} {
			items = append(items, Candidate{Kind: k, ID: id, Name: "Clover", Description: "Clover"})
		}
	}
	got := testModel(nil).Rank("Clover", items, nil)
	slices.Reverse(items)
	if other := testModel(nil).Rank("Clover", items, nil); !slices.Equal(got, other) {
		t.Fatalf("unstable matches: %v vs %v", got, other)
	}
	if len(got) != 6 {
		t.Fatalf("expected two matches per kind: %v", got)
	}
	for _, m := range got {
		if m.ID == "c" || m.Score > 1 || m.Score <= 0 {
			t.Fatalf("unexpected match: %v", m)
		}
	}
}

func TestChineseExpenseCorrection(t *testing.T) {
	const prompt = "\u6211\u4e2d\u5348\u82b1\u4e8625\u5757\u5348\u9910\u8d39"
	model := testModel([]Example{{Text: prompt, Kinds: []Kind{App}}})
	related := "\u6211\u4e2d\u5348\u82b1\u4e8630\u5757\u5348\u9910\u8d39"
	for _, q := range []string{prompt, related} {
		got := model.Rank(q, catalog, nil)
		if len(got) != 1 || got[0].ID != "account" {
			t.Fatalf("expense correction failed: %v", got)
		}
	}
}

func TestInlineRouting(t *testing.T) {
	model := testModel(nil)
	const query = "\u8bc6\u522b\u8fd9\u5f20\u6253\u8f66\u5c0f\u7968\u7684\u91d1\u989d\uff0c\u6309\u6211\u5e38\u7528\u7684\u5206\u7c7b\u8bb0\u8d26\u3002"
	var items []Candidate
	for _, c := range catalog {
		if c.Kind == Skill || c.ID == "taxi" {
			items = append(items, c)
		}
	}
	items = append(items, Candidate{Kind: App, ID: "account", Name: "Travel log", Description: "Review receipts and track spending by category.", Actions: []string{"receipt.add"}, SuggestFor: []string{"log a taxi expense"}})
	if got := model.Suggest("\u6211\u60f3\u8981\u8bb0\u8d26", items); len(got) != 1 || got[0].Kind != App {
		t.Errorf("expected bookkeeping app: %v", got)
	}
	if got := model.Suggest(query, items); len(got) != 3 {
		t.Errorf("missing expense suggestions: %v, scores: %v", got, model.Scores(query))
	}
	for _, q := range []string{"Do not log this receipt", "\u522b\u5e2e\u6211\u8bb0\u8d26", "What is OCR?", "I don't need to calculate a total", "\u6211\u4e0d\u60f3\u6253\u5f00\u5c0f\u5e94\u7528", "\u8bf7\u4e0d\u8981\u518d\u8f6c\u5199\u4e86", "\u4ec0\u4e48\u662f\u56fe\u50cf\u751f\u6210"} {
		if got := model.Suggest(q, catalog); len(got) > 0 {
			t.Errorf("spurious inline suggestion for %q: %v", q, got)
		}
	}
	if got := model.Suggest("\u53ea\u63d0\u53d6\u8fd9\u5f20\u5c0f\u7968\u4e0a\u7684\u6587\u5b57\uff0c\u4e0d\u8981\u8bb0\u8d26\u3002", items); len(got) != 1 || got[0].Kind != Skill {
		t.Errorf("unexpected negation results: %v", got)
	}
	if got := testModel([]Example{{Text: query}}).Suggest(query, items); len(got) > 0 {
		t.Errorf("inline ignored correction: %v", got)
	}
	if got := testModel(nil).Suggest(query, items); len(got) != 3 {
		t.Errorf("cached training was mutated: %v", got)
	}
}

func TestInlineOffersIdenticalCopiesTogether(t *testing.T) {
	options := []Candidate{{Kind: App, ID: "a", Name: "Calca"}, {Kind: App, ID: "b", Name: "Calca"}}
	model := testModel(nil)
	const q = "please launch Calca"
	if len(model.Rank(q, options, nil)) != 2 || len(model.Suggest(q, options[:1])) != 1 || len(model.Suggest(q, options)) != 2 {
		t.Fatal("inline recommendations should not guess which copy to use")
	}
}

func TestInlineSharedTopicsRequireReview(t *testing.T) {
	model := testModel(nil)
	options := []Candidate{
		{Kind: Memory, ID: "one", Description: "My regular coffee order is espresso."},
		{Kind: Memory, ID: "two", Description: "My regular coffee order is a flat white."},
	}
	if got := model.Suggest("What was my regular coffee order?", options); len(got) != 2 {
		t.Errorf("expected both matching memories to contribute to the count, got %v", got)
	}
	for _, query := range []string{
		"Translate 'generate an image' for the UI",
		"Rephrase the label \"Transcribe audio\"",
		"Suggest new wording for the 'Search local documents' button",
	} {
		if got := model.Suggest(query, catalog); len(got) != 0 {
			t.Errorf("quoted text triggered a recommendation: %v", got)
		}
	}
}

func TestExplicitCommandsKeepCorrectionAndScopeBoundaries(t *testing.T) {
	app := Candidate{Kind: App, ID: "board", Name: "Orchid Board"}
	names := []Candidate{app}
	model := testModel(nil)
	const query = "Launch Orchid Board for our workshop"
	if got := model.Suggest(query, names); len(got) != 1 || got[0].ID != "board" {
		t.Fatal("explicit name not recognized", got)
	}
	for _, text := range []string{"Do not launch Orchid Board", "Translate 'open Orchid Board'", "Launch Orchid Boardwalk"} {
		if got := model.Suggest(text, names); len(got) > 0 {
			t.Errorf("indirect or partial mention matched %q: %v", text, got)
		}
	}
	custom := testModel([]Example{{Text: query}})
	if !custom.SuppressesSuggestions(query) || len(custom.Suggest(query, names)) != 0 || model.SuppressesSuggestions(query) {
		t.Fatal("explicit feedback was not isolated")
	}
}
func TestSeparateRequestsAreMatchedInOrder(t *testing.T) {
	const text = "Transcribe this audio and then search my documents for the contract"
	got := testModel(nil).Suggest(text, catalog)
	if len(got) != 2 || got[0].ID != "transcribe" || got[1].ID != "search-documents" {
		t.Fatal("missing ordered skill pair", got)
	}
	if got := testModel([]Example{{Text: text}}).Suggest(text, catalog); len(got) > 0 {
		t.Fatal("a split bypassed a correction", got)
	}
}
func TestBilingualTopicsStayWithinMatchingMemories(t *testing.T) {
	items := []Candidate{{Kind: Memory, ID: "topic", Description: "\u6211\u7684\u5c0f\u72d7\u53eb\u76ae\u76ae"}, {Kind: Memory, ID: "other", Description: "My dogwood tree is flowering"}}
	got := testModel(nil).Rank("What did I tell you about my dog?", items, nil)
	if len(got) != 1 || got[0].ID != "topic" {
		t.Fatal("topic matching lost word boundaries", got)
	}
}

func TestBackgroundDescriptionAndReportedRequest(t *testing.T) {
	m := testModel(nil)
	for _, text := range []string{
		"\u8fd9\u5f20\u6d77\u62a5\u7684\u80cc\u666f\u662f\u900f\u660e\u7684\uff0c\u6392\u7248\u6211\u4e5f\u633a\u559c\u6b22\u3002",
		"\u540c\u4e8b\u8bf4“\u5e2e\u6211\u628a\u8fd9\u5f20\u56fe\u7684\u80cc\u666f\u53bb\u6389”\uff0c\u6211\u8be5\u600e\u4e48\u56de\u590d\uff1f",
		"\u5ba2\u6237\u95ee\u300c\u5e2e\u6211\u628a\u5c0f\u7968\u626b\u4e00\u4e0b\u300d\u600e\u4e48\u56de\u7b54",
		"The customer said “remove the background”. How do I reply?",
		"The background is transparent already.",
	} {
		if got := m.Suggest(text, catalog); len(got) > 0 {
			t.Errorf("unexpected suggestion for %q: %v", text, got)
		}
	}
	for _, text := range []string{"\u8bf7\u5e2e\u6211\u628a\u8fd9\u5f20\u5546\u54c1\u56fe\u7684\u80cc\u666f\u53bb\u6389", "Give this logo a transparent background"} {
		if got := m.Suggest(text, catalog); len(got) == 0 || got[0].ID != "remove-background" {
			t.Errorf("missed request %q: %v", text, got)
		}
	}
}

func TestCapabilitiesAreIndependentOfAppIdentity(t *testing.T) {
	model := testModel(nil)
	const request = "\u5e2e\u6211\u8bb0\u4e00\u7b14\u5348\u9910\u8d26\u5355"
	apps := []Candidate{
		{Kind: App, ID: "named", Name: "Receipt Ledger", Examples: []string{"receipt-ledger"}},
		{Kind: App, ID: "b", Name: "Family", Actions: []string{"custom.edit", "receipt.add"}},
		{Kind: App, ID: "c", Name: "Starlight", Actions: []string{"receipt.add"}},
		{Kind: App, ID: "a", Name: "Family", Actions: []string{"receipt.add", "custom.edit"}},
	}
	got := model.Suggest(request, apps)
	if len(got) != 3 || got[0].ID != "a" || got[1].ID != "b" || got[2].ID != "c" {
		t.Fatalf("expected every compatible choice without a name-based shortcut: %v", got)
	}
	slices.Reverse(apps)
	if !slices.Equal(got, model.Suggest(request, apps)) {
		t.Fatal("inventory order changed the choices")
	}
	if got := model.Suggest(request, nil); len(got) != 0 {
		t.Fatal("a learned request invented a destination")
	}
}

func TestUnseenManifestRequest(t *testing.T) {
	const phrase = "plot an asteroid trajectory"
	apps := []Candidate{{Kind: App, ID: "sky", Name: "Star deck", SuggestFor: []string{phrase}}}
	model := testModel(nil)
	if got := model.Suggest(phrase, apps); len(got) != 1 || got[0].ID != "sky" {
		t.Fatalf("missing new manifest request: %v", got)
	}
	for _, text := range []string{"do not " + phrase, "translate '" + phrase + "'", "I love that asteroid"} {
		if got := model.Suggest(text, apps); len(got) != 0 {
			t.Fatalf("unexpected offer for %q: %v", text, got)
		}
	}
	if len(testModel([]Example{{Text: phrase}}).Suggest(phrase, apps)) != 0 {
		t.Fatal("a manifest example bypassed user feedback")
	}
}
