package localmodels

import "testing"

func TestOfflineSuggestions(t *testing.T) {
	for memory, want := range map[uint64]string{0: Qwen15BID, 8: Qwen35TwoBID, 16: Qwen35FourBID} {
		if got := suggestedWriter(memory << 30); got != want || !IsChatModel(got) {
			t.Fatalf("memory tier %d: got %s, want %s", memory, got, want)
		}
	}
}
