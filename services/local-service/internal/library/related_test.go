package library

import "testing"

func TestMemoryTermsKeepShortTopicsAndHanPairs(t *testing.T) {
	got := terms("I prefer tea and AI with \u6d77\u8fb9\u6563\u6b65.")
	for _, word := range []string{"tea", "ai", "\u6d77\u8fb9", "\u6563\u6b65"} {
		if !got[word] {
			t.Fatalf("missing topic %q", word)
		}
	}
	for _, word := range []string{"i", "prefer", "and", "with"} {
		if got[word] {
			t.Fatalf("unexpected filler %q", word)
		}
	}
}
