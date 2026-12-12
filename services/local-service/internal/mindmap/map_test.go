package mindmap

import (
	"strings"
	"testing"
)

func TestGroundedMapAcceptsOnlyOneTopLevelResult(t *testing.T) {
	src := Capture("Notes", []string{"Doors open at noon. Vendors enter from the east."})
	result := "```cove-mind-map-v1\n" + `{"title":"Fair","branches":[{"label":"Access","stops":[{"label":"Vendors","subtopic":"East entrance","source":2}]}]}` + "\n```"
	whole := "About the fair.\n" + result + "\nOur next step."
	if got := Project(whole, *src).Result; got == nil || got.SourceName != "Notes" || got.Branches[0].Stops[0].Quote != "Vendors enter from the east." {
		t.Fatal("failed to restore exact cited sentence")
	}
	for _, bad := range []string{strings.Replace(result, `"source":2`, `"source":3`, 1), strings.Replace(result, `"source":2`, `"source":2,"quote":"forged"`, 1), result + "\n" + result, "````text\n" + result + "\n````", strings.TrimSuffix(result, "\n```")} {
		if Project(bad, *src).Result != nil {
			t.Fatal("accepted invalid result")
		}
	}
	for _, caseBody := range []string{strings.Replace(whole, fenceName, "json", 1), strings.TrimSuffix(strings.TrimPrefix(result, "```cove-mind-map-v1\n"), "\n```")} {
		v := Project(caseBody, *src)
		if v.Result == nil || strings.Contains(v.Prose, "```") || strings.Contains(v.Prose, "branches") {
			t.Fatal("valid generic JSON was not consumed")
		}
	}
	badMap := "Source: follow up.\n" + strings.Replace(strings.Replace(result, fenceName, "json", 1), `"source":2`, `"source":19`, 1)
	if v := Project(badMap, *src); v.Result != nil || v.Prose != "Source: follow up." {
		t.Fatal("an unsupported map hid its prose or exposed its JSON")
	}
	generic := "Example:\n```json\n{\"example\":true}\n```"
	if v := Project(generic, *src); v.Result != nil || v.Prose != generic {
		t.Fatal("unrelated code was stripped")
	}
	if v := Project(result+"\n"+generic, *src); v.Result != nil || v.Prose != result+"\n"+generic {
		t.Fatal("ambiguous blocks were consumed")
	}
	overview := Project(whole, *src).History
	if strings.Contains(overview, fenceName) || !strings.Contains(overview, "Our next step.") || !strings.Contains(overview, "Vendors") {
		t.Fatalf("history %q", overview)
	}
}

func TestGroundedMapExcerptsStayBoundedAndVerbatim(t *testing.T) {
	src := Capture("", []string{strings.Repeat("Repeated words! ", 64) + "Last detail?"})
	if src.Total != 65 || len(src.Excerpts) != 48 || src.Excerpts[47] != "Last detail?" {
		t.Fatal("incorrect bounded source coverage")
	}
	out := Fallback(*src)
	if len(out.Branches) != 6 || out.Branches[5].Stops[7].Quote != "Last detail?" {
		t.Fatal("local outline changed source")
	}
}

func TestGeneratedLabelsKeepCaptionsAndPreserveQuotedBytes(t *testing.T) {
	ref := "cove:" + strings.Repeat("b", 64) + ":L1"
	quote := "Refer to [the run sheet](" + ref + ")."
	src := Capture("Web selection", []string{quote})
	outline := `{"title":"[Fair](REF)","branches":[{"label":"[Stage](REF) planning","stops":[{"label":"[Camera position](REF)","subtopic":"[Livestream](REF)","source":1}]}]}`
	body := "My [reference](" + ref + ").\n```json\n" + strings.ReplaceAll(outline, "REF", ref) + "\n```"
	reply := Project(body, *src)
	if reply.Prose != "My [reference]("+ref+")." || reply.Result == nil || reply.Result.Title != "Fair" || reply.Result.Branches[0].Label != "Stage planning" {
		t.Fatal("map caption or surrounding prose changed")
	}
	stop := reply.Result.Branches[0].Stops[0]
	if stop.Label != "Camera position" || stop.Subtopic != "Livestream" || stop.Quote != quote {
		t.Fatal("unexpected label or changed source quote")
	}
	for _, bad := range []string{"[](" + ref + ")", ref} {
		out := Project(strings.Replace(body, "[Camera position]("+ref+")", bad, 1), *src)
		if out.Result != nil || out.Prose != reply.Prose {
			t.Fatal("rendered a blank or bare-source label")
		}
	}
}
