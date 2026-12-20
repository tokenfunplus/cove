package intent

import (
	"slices"
	"strings"
	"testing"
)

// Handwritten regression set. Expected IDs are concrete suggestions from
// the test catalog. These prompts are separate from the expansion templates.
// They measure our synthetic scenarios and cannot estimate field accuracy.
var evaluation = []struct{ prompt, want string }{
	{"Read text from the attached PDF and show me the results", "ocr"},
	{"Could you run OCR on a street sign?", "ocr"},
	{"\u5e2e\u5fd9\u628a\u76f8\u518c\u4e2d\u7684\u56fe\u8f6c\u6587\u5b57", "ocr"},
	{"\u8bfb\u51fa\u8fd9\u5f20\u622a\u56fe\u91cc\u7684\u6587\u5b57\u5427", "ocr"},
	{"Transcribe the phone interview to a transcript", "transcribe"},
	{"Please turn our lecture recording into text", "transcribe"},
	{"\u6211\u6709\u4e2a\u8bbf\u8c08\u9700\u8981\u8f6c\u5199\u6210\u7a3f", "transcribe"},
	{"\u8bed\u97f3\u8f6c\u6587\u5b57\uff0c\u4fdd\u7559\u65f6\u95f4\u6233", "transcribe"},
	{"Remove the background around this bottle", "remove-background"},
	{"Give the logo a transparent background", "remove-background"},
	{"\u8fd9\u5f20\u5408\u7167\u8bf7\u5e2e\u5fd9\u62a0\u56fe", "remove-background"},
	{"\u628a\u767d\u5e95\u53bb\u6389\uff0c\u505a\u6210\u900f\u660e\u80cc\u666f", "remove-background"},
	{"Draw a purple steam engine at sunrise", "generate-image"},
	{"Can you generate an image showing two kites?", "generate-image"},
	{"\u80fd\u753b\u5f20\u6c34\u58a8\u98ce\u683c\u7684\u5c71\u666f\u5417", "generate-image"},
	{"\u751f\u6210\u4e00\u5f20\u9ed1\u767d\u732b\u7684\u6d77\u62a5", "generate-image"},
	{"Search my local files for references to quarterly earnings", "search-documents"},
	{"Find library documents mentioning Seattle", "search-documents"},
	{"\u641c\u4e00\u4e0b\u6587\u6863\u4e2d\u7684\u53d1\u8d27\u5730\u5740", "search-documents"},
	{"\u4ece\u672c\u5730\u6587\u6863\u627e\u4e0a\u5b66\u671f\u7684\u7b14\u8bb0", "search-documents"},
	{"Can you log a receipt from yesterday?", "account"},
	{"Open my expense ledger again", "account"},
	{"\u5e2e\u5fd9\u8bb0\u4e00\u7b14\u6628\u665a\u7684\u5730\u94c1\u652f\u51fa", "account"},
	{"\u60f3\u6d4f\u89c8\u6700\u8fd1\u7684\u6d88\u8d39\u8bb0\u5f55", "account"},
	{"Calculate the monthly cost of two subscriptions", "math"},
	{"Bring up Calca please", "math"},
	{"\u8bf7\u5e2e\u6211\u8ba1\u7b97\u4e00\u4e0b\u7a0e\u540e\u6536\u5165", "math"},
	{"\u7b97\u7b97\u9996\u4ed8\u6b3e\u548c\u6708\u4f9b", "math"},
	{"Review Japanese words from my trip", "cards"},
	{"\u4eca\u5929\u8fd8\u6ca1\u590d\u4e60\u65e5\u8bed\u5361\u7247\uff0c\u5e2e\u6211\u6253\u5f00", "cards"},
	{"Please launch the Tree House workspace", "park"},
	{"Show my trail planner for this weekend", "park"},
	{"What was my regular coffee order?", "coffee"},
	{"Do you remember if I drink oat milk?", "coffee"},
	{"\u8fd8\u8bb0\u5f97\u6211\u7684\u732b\u54aa\u53eb\u4ec0\u4e48\u540d\u5b57\u5417", "pet"},
	{"\u6309\u6211\u7684\u4e60\u60ef\u6253\u8f66\u8d39\u5e94\u8be5\u7b97\u54ea\u4e00\u7c7b", "taxi"},
	{"OCR this receipt then file it in my ledger", "account ocr"},
	{"\u4ece\u53d1\u7968\u91cc\u63d0\u53d6\u6587\u5b57\uff0c\u7136\u540e\u8bb0\u5f55\u8fd9\u7b14\u5f00\u9500", "account ocr"},
	{"\u5e2e\u5fd9\u628a\u4eca\u5929\u7684\u6253\u8f66\u8d39\u6309\u6211\u5e38\u7528\u7684\u5206\u7c7b\u8bb0\u4e00\u7b14", "account taxi"},
	{"\u53ea\u8981\u62a0\u56fe\uff0c\u4e0d\u7528\u63d0\u53d6\u6587\u5b57", "remove-background"},
	{"Can you open my ledger without scanning anything?", "account"},
	{"Transcribe my recording but do not generate an image", "transcribe"},
	{"What are the weaknesses of OCR software?", ""},
	{"Tell me why an invoice needs a receipt.", ""},
	{"What is Calca used for?", ""},
	{"Can you explain how a calculator works?", ""},
	{"Write a sonnet about a coffee shop", ""},
	{"Is a transparent background always better?", ""},
	{"Can birds recognize text?", ""},
	{"Do Japanese flashcards really improve retention?", ""},
	{"Give me a history of Japanese vocabulary", ""},
	{"I found an old receipt in my bag", ""},
	{"I can draw a map by hand", ""},
	{"What does the word transcribe mean?", ""},
	{"I like to hike in the mountains", ""},
	{"Nice to meet you!", ""},
	{"I don't want to open Calca or Tree House.", ""},
	{"Please do not transcribe the lecture", ""},
	{"\u6211\u4e0d\u9700\u8981\u751f\u6210\u56fe\u7247\u4e86", ""},
	{"\u4e0d\u8981\u7ed9\u6211\u6253\u5f00\u65e5\u8bed\u590d\u4e60\u8f6f\u4ef6", ""},
	{"\u8bf7\u63cf\u8ff0\u4e00\u4e0b\u8bb0\u8d26\u7684\u5386\u53f2", ""},
	{"\u56fe\u50cf\u8bc6\u522b\u548c\u6587\u5b57\u8bc6\u522b\u6709\u4ec0\u4e48\u533a\u522b", ""},
	{"\u4e3a\u4ec0\u4e48\u8981\u4fdd\u7559\u9910\u5385\u5c0f\u7968", ""},
	{"\u4f60\u89c9\u5f97\u5b66\u4e60\u65e5\u8bed\u503c\u5f97\u5417", ""},
	{"\u8ba1\u7b97\u673a\u89c6\u89c9\u80fd\u505a\u4ec0\u4e48", ""},
	{"\u5e2e\u6211\u60f3\u4e09\u4e2a\u7ed8\u753b\u6d3b\u52a8\u7684\u540d\u5b57", ""},
	{"\u751f\u6210\u56fe\u7247\u9700\u8981\u4ec0\u4e48\u6837\u7684\u663e\u5361", ""},
	{"\u900f\u660e\u80cc\u666f\u6709\u4ec0\u4e48\u7528\u9014", ""},
	{"\u7ed9\u6211\u8bb2\u8bb2\u5496\u5561\u7684\u8d77\u6e90", ""},
	{"\u65e5\u8bed\u5355\u8bcd\u600e\u4e48\u80cc\u6548\u679c\u597d", ""},
	{"\u4eca\u5929\u53ea\u662f\u968f\u4fbf\u804a\u804a", ""},
	{"\u6211\u8981\u7ec3\u4e60\u82f1\u8bed\u53e3\u8bed", ""},
}

func TestRoutingEvaluation(t *testing.T) {
	evaluateRouting(t, evaluation)
}

func evaluateRouting(t *testing.T, cases []struct{ prompt, want string }) {
	corpus := trainingExamples()
	seen := map[string]bool{}
	for _, e := range corpus {
		key := normalize(e.Text)
		if seen[key] || key == "" {
			t.Fatal("empty or duplicate training example")
		}
		seen[key] = true
	}
	t.Logf("Training examples: %d (%d original)", len(corpus), len(seeds))
	for _, e := range cases {
		for _, id := range strings.Fields(e.want) {
			if !slices.ContainsFunc(catalog, func(c Candidate) bool { return c.ID == id }) {
				t.Errorf("unknown evaluation target %q", id)
			}
		}
		if seen[normalize(e.prompt)] {
			t.Errorf("training overlap or duplicate evaluation: %q", e.prompt)
		}
		seen[normalize(e.prompt)] = true
	}
	baseline := fit(seeds)
	expanded := Train(nil)
	for _, mode := range []struct {
		name  string
		model *Model
		auto  bool
	}{
		{"original seeds", baseline, false},
		{"expanded", expanded, false},
		{"inline", expanded, true},
	} {
		t.Run(mode.name, func(t *testing.T) {
			var exact, truePos, predicted, expected, ordinary, falseAlarms int
			for _, e := range cases {
				var got []Match
				if mode.auto {
					got = mode.model.Suggest(e.prompt, catalog)
				} else {
					got = mode.model.Rank(e.prompt, catalog, nil)
				}
				want := strings.Fields(e.want)
				var hits int
				for _, m := range got {
					if slices.Contains(want, m.ID) {
						hits++
					}
				}
				if len(want) == 0 {
					ordinary++
					if len(got) > 0 {
						falseAlarms++
					}
				}
				if hits == len(want) && len(got) == len(want) {
					exact++
				} else {
					t.Logf("%q got %v want %v", e.prompt, got, want)
				}
				truePos += hits
				predicted += len(got)
				expected += len(want)
			}
			precision := float64(truePos) / float64(max(predicted, 1))
			recall := float64(truePos) / float64(max(expected, 1))
			t.Logf("Exact %d/%d, micro precision %.1f%% (%d/%d), micro recall %.1f%% (%d/%d), ordinary triggers %d/%d",
				exact, len(cases), precision*100, truePos, predicted, recall*100, truePos, expected, falseAlarms, ordinary)
			if mode.auto && (precision < 0.95 || recall < 0.90) {
				t.Error("inline routing regression on the bilingual scenarios")
			}
			if mode.auto && falseAlarms != 0 {
				t.Errorf("inline suggestions interrupted %d ordinary chats in the fixture", falseAlarms)
			}
		})
	}
}

func BenchmarkColdTraining(b *testing.B) {
	for b.Loop() {
		fit(trainingExamples())
	}
}

func BenchmarkCorrection(b *testing.B) {
	Train(nil)
	edits := []Example{{"Plan a moon observation", []Kind{App}}}
	for b.Loop() {
		Train(edits)
	}
}

func BenchmarkInline(b *testing.B) {
	model := Train(nil)
	for b.Loop() {
		model.Suggest("\u8bc6\u522b\u8fd9\u5f20\u6253\u8f66\u5c0f\u7968\u7684\u91d1\u989d\uff0c\u6309\u6211\u5e38\u7528\u7684\u5206\u7c7b\u8bb0\u8d26\u3002", catalog)
	}
}
