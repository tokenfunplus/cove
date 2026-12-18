package interactive

import (
	"encoding/json"
	"strconv"
	"strings"
	"unicode/utf16"
)

// ValidVisualState binds every edit, including pinned scenarios, to an
// immutable validated document. The view additionally checks its widget
// slots and computed series before saving or restoring a frame.
func ValidVisualState(raw []byte, root Visual) bool {
	value, err := decodeBounded(raw, 256<<10, func(n json.Number) bool { _, e := n.Float64(); return e == nil })
	if err != nil || root == nil {
		return false
	}
	frame, err := object(value, "version fields scenarios")
	if err != nil || frame["version"] != json.Number("1") {
		return false
	}
	nodes := map[string]Visual{}
	var visit func(Visual)
	visit = func(n Visual) {
		nodes[stringValue(n["id"])] = n
		children, _ := list(n["children"])
		for _, c := range children {
			visit(c.(map[string]any))
		}
	}
	visit(root)
	valid := func(v any) bool {
		fields, ok := v.(map[string]any)
		if !ok || len(fields) > len(nodes) {
			return false
		}
		for id, patch := range fields {
			edits, ok := patch.(map[string]any)
			if !ok || nodes[id] == nil {
				return false
			}
			for k, x := range edits {
				if !validVisualEdit(nodes[id], k, x) {
					return false
				}
			}
		}
		return true
	}
	scenarios, ok := list(frame["scenarios"])
	if !ok || len(scenarios) > 3 || !valid(frame["fields"]) {
		return false
	}
	for _, s := range scenarios {
		entry, err := object(s, "title fields")
		name := stringValue(entry["title"])
		if err != nil || strings.TrimSpace(name) == "" || len(utf16.Encode([]rune(name))) > 32 || !valid(entry["fields"]) {
			return false
		}
	}
	return true
}

var visualSlots = map[string]string{
	"Itinerary":      "rows order skipped day selected",
	"StudyDeck":      "ids index repeat revealed",
	"DecisionMatrix": "criteria", "RecipeScaler": "scale done",
	"Agenda": "length done", "Ideas": "choice", "Flow": "chosen",
	"Chart": "focus metric", "Timeline": "focus metric", "BudgetPlanner": "focus metric",
}

func validVisualEdit(node Visual, key string, value any) bool {
	kind := stringValue(node["type"])
	n, isInt := boundedInteger(value)
	str, isText := value.(string)
	count := func(key string) int { items, _ := list(node[key]); return len(items) }
	switch key {
	case "revision":
		number, ok := value.(json.Number)
		v, err := number.Int64()
		return ok && err == nil && v >= 0 && v < 1<<53
	case "slots":
		keys, ok := visualSlots[kind]
		_, err := object(value, keys)
		return ok && err == nil
	case "text":
		if !isText {
			return false
		}
		if kind == "TextInput" {
			return len(utf16.Encode([]rune(str))) <= 480
		}
		options, _ := list(node["options"])
		for _, option := range options {
			if option == str {
				return true
			}
		}
	case "value":
		lo, _ := boundedInteger(node["min"])
		hi, _ := boundedInteger(node["max"])
		return kind == "Slider" && isInt && n >= lo && n <= hi
	case "limit":
		return kind == "BudgetPlanner" && node["limitFrom"] == nil && isText && len(utf16.Encode([]rune(str))) <= 64
	case "amounts":
		amounts, ok := value.(map[string]any)
		if !ok || kind != "BudgetPlanner" {
			return false
		}
		for id, v := range amounts {
			i, err := strconv.Atoi(id)
			amount, ok := v.(json.Number)
			if err != nil || strconv.Itoa(i) != id || i < 0 || i >= count("items") || !ok {
				return false
			}
			x, err := amount.Float64()
			if err != nil || x < 0 || x > 1500000000 {
				return false
			}
		}
		return true
	case "speed", "angle":
		return kind == "Projectile" && isInt && n >= 5 && n <= 85 && (key == "angle" || n <= 35)
	case "page":
		return (kind == "Tabs" || kind == "Stepper" || kind == "Carousel") && isInt && n >= 0 && n < count("children")
	case "focus":
		return kind == "Chart" && isInt && n >= 0 && n < count("rows")
	case "expanded", "hidden":
		size, minIndex := count("children"), 0
		if key == "hidden" {
			if kind != "Chart" || node["kind"] == nil {
				return false
			}
			size, minIndex = count("headers"), 1
			if node["kind"] == "scatter" {
				minIndex = 2
			}
		} else if kind != "Accordion" {
			return false
		}
		indices, ok := list(value)
		if !ok || len(indices) > size || (key == "hidden" && len(indices) >= size-minIndex) {
			return false
		}
		seen := map[int]bool{}
		for _, v := range indices {
			i, ok := boundedInteger(v)
			if !ok || i < minIndex || i >= size || seen[i] {
				return false
			}
			seen[i] = true
		}
		return true
	}
	return false
}
