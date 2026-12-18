package interactive

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestVisualReplyContractAndHistory(t *testing.T) {
	raw, err := os.ReadFile("../../../../packages/api-contract/fixtures/visual-reply.json")
	if err != nil {
		t.Fatal(err)
	}
	for _, body := range []string{string(raw), "Prose\n\n```cove-ui\n" + string(raw) + "```", "\n```json\n" + string(raw) + "```"} {
		doc, marked, err := ExtractVisual(body)
		if err != nil || !marked || doc["title"] != "A weekend in Monterey" {
			t.Fatalf("missing visual reply: %v", err)
		}
		if HistoryText(body) != body {
			t.Fatal("changed legacy history")
		}
		history := ProjectHistory(body, true)
		if !strings.Contains(history, "Kayaking") || !strings.Contains(history, "138.5") || strings.Contains(history, "followUp") || strings.Contains(history, "cove_ui") {
			t.Fatal("incorrect projection")
		}
	}
	if _, ok, err := ParseVisual([]byte(`{"cove_ui":1}`)); ok || err != nil {
		t.Fatal("legacy card intercepted")
	}
	if _, err := Normalize(raw); err == nil {
		t.Fatal("visual reply treated as stateful card")
	}
	if _, ok, err := ExtractVisual(string(raw) + "\n" + string(raw)); ok && err == nil {
		t.Fatal("accepted two roots")
	}
}

func TestVisualCannotEnterLegacyRepair(t *testing.T) {
	raw, err := os.ReadFile("../../../../packages/api-contract/fixtures/interactive-cards.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases struct{ Valid []struct{ Source string } }
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	source := cases.Valid[0].Source
	if _, err := Normalize([]byte(source)); err != nil {
		t.Fatal(err)
	}
	mixed := strings.Replace(source, "{", `{"cove_ui":2,`, 1)
	if _, err := Normalize([]byte(mixed)); err == nil {
		t.Fatal("accepted ambiguous visual and canonical versions")
	}
}

func TestVisualCatalog(t *testing.T) {
	for _, body := range []string{
		`"children":[{"type":"Form","id":"group","children":[{"type":"TextInput","id":"name","label":"Name"},{"type":"Select","label":"Season","options":["Spring","Summer"]}]},{"type":"Metric","source":"name","field":"value","label":"Name"},{"type":"Action","target":"group","action":"followUp"}]`,
		`"type":"Columns","children":[{"type":"Card","children":[{"type":"Text","content":"Hello"}]},{"type":"Letter","content":"Read me"}]`,
		`"type":"Agenda","rows":[[480,510,"Bus"],[510,570,"Tour"]]`,
		`"type":"Ideas","rows":[["One","First"],["Two","Second"]]`,
		`"type":"Flow","paths":[["Start","Finish"]]`,
		`"children":[{"type":"Projectile","id":"flight"},{"type":"Metric","source":"flight","field":"peak","label":"Peak"}]`,
		`"type":"DecisionMatrix","headers":["Place","Food","Ride"],"rows":[["A",2,4],["B",1,2]]`,
	} {
		doc, ok, err := ParseVisual([]byte(`{"cove_ui":2,` + body + "}"))
		if err != nil || !ok || doc["id"] != "@0" {
			t.Fatalf("catalog rejected %s: %v", body, err)
		}
		if strings.Contains(body, "DecisionMatrix") {
			b, _ := json.Marshal(doc)
			if !strings.Contains(string(b), `["A","2","4"]`) {
				t.Fatal("non-string cell returned")
			}
		}
	}
}

func TestVisualRejectsInvalidOrExecutableData(t *testing.T) {
	for _, body := range []string{
		`"type":"Text","content":"Hi","content":"Override"`,
		`"type":"Text","content":"Hi","onClick":"script()"`,
		`"type":"Text","content":"Hi","id":"constructor"`,
		`"type":null,"children":[{"type":"Text","content":"Hi"}]`,
		`"type":"JavaScript","content":"Hello"`,
		`"type":"Metric","label":"Peak","field":"peak","source":"unknown"`,
		`"type":"Chart","id":"a","source":"a"`,
		`"type":"BudgetPlanner","items":[{"label":"A","amount":2.001},{"label":"B","amount":0}],"currency":"EUR"`,
		`"type":"Agenda","rows":[[480,510,"Bus"],[490,530,"Tour"]]`,
		`"type":"StudyDeck","headers":["A","B"],"rows":[["Q","A"],["Q"]]`,
		`"type":"Select","label":"Season","options":["A","B"],"value":"C"`,
		`"type":"Form","children":[{"type":"Text","content":"Hi"}]`,
		`"children":[{"type":"Text","id":"a","content":"Hi"},{"type":"Text","id":"a","content":"Hello"}]`,
		`"children":[{"type":"Slider","id":"a","min":0,"max":4,"value":0,"label":"Amount"},{"type":"Action","action":"set","value":5,"target":"a"}]`,
		`"children":[{"type":"Text","id":"a","content":"Hi"},{"type":"Action","action":"openURL","target":"a"}]`,
		`"children":[{"type":"Card","children":[{"type":"Card","children":[{"type":"Card","children":[{"type":"Card","children":[{"type":"Card","children":[{"type":"Text","content":"Too deep"}]}]}]}]}]}]`,
		`"children":[` + strings.Repeat(`{"type":"Text","content":"x"},`, 29) + `{"type":"Text","content":"x"}]`,
	} {
		if doc, _, err := ParseVisual([]byte(`{"cove_ui":2,` + body + "}")); err == nil || doc != nil {
			t.Fatalf("unexpectedly accepted %s", body)
		}
	}
}
