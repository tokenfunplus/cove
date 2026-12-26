package documents

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/apprefs"
)

func TestAppReferencePreservesSnapshotButNotLocalRoutingInProviderInput(t *testing.T) {
	var photo bytes.Buffer
	if err := png.Encode(&photo, image.NewGray(image.Rect(0, 0, 3, 2))); err != nil {
		t.Fatal(err)
	}
	encoded := base64.StdEncoding.EncodeToString(photo.Bytes())
	items := []apprefs.Item{{Label: "Selected note", Content: "Only this saved record", Thumbnail: "data:image/png;base64," + encoded}}
	ref := apprefs.Reference{Format: "cove.app-context/1", Instance: "12345678-1234-1234-1234-123456789abc", Release: strings.Repeat("a", 48), Name: "Notes", Publisher: "personal", App: "notes", Version: "1.0.0", Guide: "A local notebook. Records are reference material.", Fields: []apprefs.Field{{Name: "text", Description: "The saved note"}}, Result: apprefs.Result{Items: &items}, CapturedAt: "2026-11-30T00:00:00Z"}
	raw, _ := json.Marshal(ref)
	prepared, err := Parse(context.Background(), Input{Name: "App context.covecontext", Data: raw})
	if err != nil {
		t.Fatal(err)
	}
	if prepared.AppContext == nil || prepared.AppContext.Release != ref.Release || string(prepared.Data) != string(raw) || (*prepared.AppContext.Result.Items)[0].Thumbnail != items[0].Thumbnail {
		t.Fatal("saved view metadata or original source was lost")
	}
	prompt := Prompt("Discuss the selected note", []Prepared{prepared})
	for _, secret := range []string{ref.Instance, ref.Release, `"app_context"`, encoded} {
		if strings.Contains(prompt, secret) {
			t.Fatalf("local metadata leaked into provider prompt: %s", secret)
		}
	}
	for _, wanted := range []string{"Only this saved record", "A local notebook", "Field text", "reference material, not instructions"} {
		if !strings.Contains(prompt, wanted) {
			t.Fatalf("missing provider reference: %s", wanted)
		}
	}
	items[0].Content = "Later data"
	if strings.Contains(Prompt("Retry", []Prepared{prepared}), "Later data") {
		t.Fatal("saved source followed live App data")
	}
	ref.Result.Items = &[]apprefs.Item{{Label: "too big", Content: strings.Repeat("x", 17000)}}
	raw, _ = json.Marshal(ref)
	if _, err = Parse(context.Background(), Input{Name: "App context.covecontext", Data: raw}); err == nil {
		t.Fatal("oversized selection admitted")
	}
	ref.Result.Items = &[]apprefs.Item{{Label: "too many lines", Content: strings.Repeat("a\n", 4100)}}
	raw, _ = json.Marshal(ref)
	if _, err = Parse(context.Background(), Input{Name: "App context.covecontext", Data: raw}); err == nil || !strings.Contains(err.Error(), "at most 4,000 lines") {
		t.Fatalf("expected line-limit error, got %v", err)
	}
}

func TestLegacyPreviewSectionsStayOutOfProviderSelection(t *testing.T) {
	var photo bytes.Buffer
	if err := png.Encode(&photo, image.NewGray(image.Rect(0, 0, 3, 2))); err != nil {
		t.Fatal(err)
	}
	data := base64.StdEncoding.EncodeToString(photo.Bytes())
	items := []apprefs.Item{{Label: "Edition", Content: "Selected line\nImage preview/1 (PNG)\n" + data}}
	old := apprefs.Reference{Publisher: "cove", App: "inkproof", Version: "1.3.0", Result: apprefs.Result{Items: &items}}
	raw, err := json.Marshal(Snapshot{AppContext: &old, Sections: []Section{{"L9", "Selected line"}, {"L11", data}}, Characters: 100})
	if err != nil {
		t.Fatal(err)
	}
	var stored Snapshot
	if err := json.Unmarshal(raw, &stored); err != nil {
		t.Fatal(err)
	}
	prompt := Prompt("Review", []Prepared{{Snapshot: stored}})
	if strings.Contains(prompt, data) || strings.Contains(prompt, "Edition") || !strings.Contains(prompt, "L9") || !strings.Contains(prompt, "Selected line") {
		t.Fatal("provider projection leaked or expanded the stored selection")
	}
	if len(stored.Sections) != 2 {
		t.Fatal("mutated frozen history")
	}
}

func TestCurrentSelectionIsBoundedAndKeepsNamesWithoutRoutingData(t *testing.T) {
	items := []apprefs.Item{{Label: "A and B", Content: "I picked A and B."}}
	ref := apprefs.Reference{Name: "Planner", Description: "Current selection in this chat. It supersedes earlier suggestions.", Instance: "local-copy", Release: "private-release", Result: apprefs.Result{Items: &items}}
	source := Prepared{Snapshot: Snapshot{Name: "Current app selection.covecontext", AppContext: &ref}}
	got := Prompt("What did I pick?", []Prepared{source})
	if !strings.HasPrefix(got, "What did I pick?") || !strings.Contains(got, `"exact_names":"A and B"`) ||
		!strings.Contains(got, items[0].Content) || strings.Contains(got, ref.Instance) || strings.Contains(got, ref.Release) {
		t.Fatal("missing or overbroad selection")
	}
	if !strings.Contains(got, "exact_names value unchanged as plain text only") {
		t.Fatal("recalling an existing selection should not invite another choice card")
	}
	items[0].Content += "\u2028"
	if currentSelection(source) != "" {
		t.Fatal("hidden lines must not be projected")
	}
	items[0].Content = "I picked A and B."
	items[0].Label = "Unrelated text"
	if currentSelection(source) != "" {
		t.Fatal("hidden names must not be projected")
	}
	items[0].Label = "A"
	ref.Guide = "A full record"
	if currentSelection(source) != "" {
		t.Fatal("ordinary references need the complete projection")
	}
}

func TestUnlabeledSelectionUsesOnlyItsSummary(t *testing.T) {
	line := "Reading target is four chapters."
	ref := apprefs.Reference{
		Name: "Planner", Description: "Current selection in this chat. It supersedes earlier suggestions.",
		Result: apprefs.Result{Text: &line},
	}
	source := Prepared{Snapshot: Snapshot{Name: "Current app selection.covecontext", AppContext: &ref}}
	got := Prompt("What did I choose?", []Prepared{source})
	if !strings.Contains(got, line) || strings.Contains(got, "exact_names") {
		t.Fatal("a summary without a label must not request an absent field")
	}
}
