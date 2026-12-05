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
