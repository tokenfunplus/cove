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
