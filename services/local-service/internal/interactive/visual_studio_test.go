package interactive

import (
	"os"
	"strings"
	"testing"
)

func TestVisualStudioValidatesFormulaDependencies(t *testing.T) {
	raw, err := os.ReadFile("../../../../packages/api-contract/fixtures/visual-studio.json")
	if err != nil {
		t.Fatal(err)
	}
	v, marked, err := ParseVisual(raw)
	if err != nil || !marked {
		t.Fatal("valid expressions", err)
	}
	history := visualHistory(v)
	for _, s := range []string{"Visual thread studio", "Slider hours", "Formula base", "mul"} {
		if !strings.Contains(history, s) {
			t.Fatal("missing projected dependency", s)
		}
	}
	for _, expr := range []string{`["if",1,2,"self"]`, `["is","self","member"]`, `["pow",2]`, `["eval","self"]`, `"missing"`, `["abs",["abs",["abs",["abs",["abs",["abs",["abs",0]]]]]]]`} {
		_, _, err := ParseVisual([]byte(`{"cove_ui":2,"type":"Formula","id":"self","label":"Model","expr":` + expr + "}"))
		if err == nil {
			t.Fatal("accepted invalid expression", expr)
		}
	}
}

func TestVisualStudioRepairAndLayouts(t *testing.T) {
	for _, layout := range []string{"Grid", "Tabs", "Accordion", "Carousel", "Stepper"} {
		raw := `{"cove_ui":2,"type":"` + layout + `","children":[{"title":"Left","type":"Chart","kind":"line","headers":["Month","Sales"],"rows":[["Jan",1],["Feb",2]]},{"type":"Text","title":"Right","content":"OK"]}`
		if _, ok, err := ParseVisual([]byte(raw)); !ok || err != nil {
			t.Fatal("bounded repair", layout, err)
		}
		for _, invalid := range []string{raw[:len(raw)-1], strings.Replace(raw, `"content":`, `"content":"First","content":`, 1), strings.Replace(raw, `"line"`, `"unsupported"`, 1)} {
			if _, _, err := ParseVisual([]byte(invalid)); err == nil {
				t.Fatal("accepted malformed layout")
			}
		}
	}
}

func TestVisualStateIsBoundToControls(t *testing.T) {
	doc, ok, err := ParseVisual([]byte(`{"cove_ui":2,"children":[
   {"type":"Tabs","id":"tabs","children":[
      {"type":"Chart","id":"line","kind":"line","title":"Trend","headers":["Day","A","B"],"rows":[["M",1,2],["T",2,3]]},
      {"type":"Agenda","id":"agenda","title":"Plan","rows":[[420,450,"First"],[450,480,"Next"]]}]},
   {"type":"BudgetPlanner","id":"cost","currency":"USD","items":[{"label":"A","amount":2},{"label":"B","amount":4}]},
   {"type":"Form","children":[{"type":"TextInput","id":"name","label":"Name"},{"type":"Select","id":"team","label":"Team","options":["A","B"]}]},
   {"type":"Projectile","id":"flight"}
 ]}`))
	if !ok || err != nil {
		t.Fatal(err)
	}
	check := func(edits string) bool {
		return ValidVisualState([]byte(`{"version":1,"fields":{`+edits+`},"scenarios":[]}`), doc)
	}
	if !check(`"tabs":{"page":1},"line":{"hidden":[1],"focus":1},"cost":{"limit":"3.50","amounts":{"1":1.75}},"name":{"text":"\u6211"},"team":{"text":"A"},"agenda":{"slots":{"done":[null,true]}},"flight":{"speed":30,"angle":45}`) {
		t.Fatal("valid snapshot rejected")
	}
	for _, bad := range []string{
		`"tabs":{"page":2}`, `"line":{"hidden":[1,2]}`, `"line":{"hidden":[0]}`, `"line":{"hidden":[2,2]}`, `"line":{"focus":2}`,
		`"agenda":{"slots":{"chosen":"A"}}`, `"cost":{"amounts":{"2":4}}`, `"cost":{"amounts":{"00":4}}`, `"cost":{"amounts":{"0":-1}}`,
		`"team":{"text":"C"}`, `"flight":{"angle":86}`, `"flight":{"speed":40}`, `"name":{"text":"` + strings.Repeat("x", 481) + `"}`,
	} {
		if check(bad) {
			t.Fatalf("accepted %s", bad)
		}
	}
}
