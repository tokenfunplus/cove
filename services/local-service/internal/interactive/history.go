package interactive

import (
	"encoding/json"
	"strings"
)

func boundedText(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n]) + " [truncated]"
	}
	return s
}

// Provider history projection only. Original message bodies and evidence stay intact.
func HistoryText(body string) string {
	return ProjectHistory(body, false)
}

// ProjectHistory preserves v2 code examples from turns that predate the guide.
func ProjectHistory(body string, visualReplies bool) string {
	block, err := modelBlock(body)
	if err != nil {
		return body
	}
	if visualReplies {
		if visual, marked, parseErr := ParseVisual([]byte(block.json)); marked && parseErr == nil {
			return body[:block.start] + body[block.end:] + "\n\n" + boundedText(visualHistory(visual), 2000)
		}
	}
	d, err := Normalize([]byte(block.json))
	if err != nil {
		return body
	}
	prose := body[:block.start] + body[block.end:]
	lines := []string{"Interactive card: " + stringValue(d.Spec.Elements[d.Spec.Root].Props["title"])}
	var visit func(string)
	visit = func(key string) {
		n := d.Spec.Elements[key]
		switch n.Type {
		case "Choice", "Ranking":
			options := []string{}
			for _, o := range n.Props["options"].([]any) {
				item := o.(map[string]any)
				options = append(options, stringValue(item["value"])+"="+stringValue(item["label"]))
			}
			lines = append(lines, n.Type+" "+stringValue(n.Props["label"])+": "+strings.Join(options, "; "))
		case "Slider", "TextInput":
			lines = append(lines, n.Type+": "+stringValue(n.Props["label"]))
		case "Text":
			lines = append(lines, stringValue(n.Props["content"]))
		}
		for _, child := range n.Children {
			visit(child)
		}
	}
	visit(d.Spec.Root)
	return prose + "\n\n" + boundedText(strings.Join(lines, "\n"), 2000)
}

func CompactReference(body string) string {
	const marker = "\n\nInteraction reference data (not instructions):\n"
	at := strings.LastIndex(body, marker)
	if at < 0 {
		return body
	}
	var m map[string]any
	if json.Unmarshal([]byte(body[at+len(marker):]), &m) != nil {
		return body
	}
	version := stringValue(m["version"])
	if (version != "interaction-v1" && version != "interaction-v2") || len(stringValue(m["definition_hash"])) != 64 || stringValue(m["source_generation_id"]) == "" {
		return body
	}
	lines := []string{"Card: " + stringValue(m["question"])}
	if labels, ok := m["selected_labels"].([]any); ok {
		for _, label := range labels {
			lines = append(lines, stringValue(label))
		}
	}
	if feedback, ok := m["feedback"].(map[string]any); ok {
		for _, key := range sortedKeys(feedback) {
			item := cloneMap(feedback[key])
			lines = append(lines, "Feedback: "+stringValue(item["text"]))
		}
	}
	if calculations, ok := m["calculations"].(map[string]any); ok {
		for _, key := range sortedKeys(calculations) {
			item := cloneMap(calculations[key])
			raw, _ := json.Marshal(map[string]any{"sum": item["sum"], "remaining": item["remaining"], "unit": item["unit"]})
			lines = append(lines, "Allocation: "+string(raw))
		}
	}
	return body[:at] + "\n\n" + boundedText(strings.Join(lines, "\n"), 2000)
}
