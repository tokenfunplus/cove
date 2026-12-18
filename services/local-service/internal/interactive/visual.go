package interactive

import (
	_ "embed"
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Visual is the validated, window-local branch of the card protocol. It has
// no continuation, writable server fields, expression evaluator or URL actions.
type Visual map[string]any

//go:embed visual-guide.txt
var visualGuide string

// VisualMarker identifies the v2 guide in immutable generation snapshots.
const VisualMarker = "\n[Cove visual replies: cove_ui 2]\n"

func VisualPrompt() string                { return VisualMarker + visualGuide }
func AdvertisedVisual(prompt string) bool { return strings.Contains(prompt, VisualMarker) }

var decimal = regexp.MustCompile(`^[0-9]{1,9}(\.[0-9]{1,2})?$`)
var currencyCode = regexp.MustCompile(`^[A-Z]{3}$`)

// The registry is closed. In particular, data fields cannot act as event
// handlers or override labels on actions that cross a workspace boundary.
var visualFields = map[string]string{
	"Grid": "children", "Tabs": "children", "Accordion": "children", "Stepper": "children", "Carousel": "children",
	"Formula": "label expr unit",
	"Stack":   "children", "Columns": "children", "Card": "children",
	"Text": "content", "Letter": "content",
	"Form": "children", "TextInput": "label value", "Select": "label options value",
	"Slider": "label min max value", "Metric": "label source field",
	"BudgetPlanner": "items limit currency limitFrom",
	"Chart":         "headers rows source kind minFrom", "Timeline": "headers rows",
	"Itinerary": "headers rows", "RecipeScaler": "headers rows",
	"StudyDeck": "headers rows", "DecisionMatrix": "headers rows",
	"Agenda": "rows", "Ideas": "rows", "Flow": "paths",
	"Projectile": "speed angle", "Action": "action target value",
}

func visualText(v any, limit int) bool {
	s := stringValue(v)
	return text(v) && utf8.RuneCountInString(s) <= limit && !strings.ContainsAny(s, "\x00\r\n")
}

func visualAmount(v any) bool {
	n, ok := v.(json.Number)
	return ok && decimal.MatchString(string(n))
}

// ExtractVisual distinguishes legacy cards from a v2 document. Invalid v2
// input never falls through to permissive legacy normalization.
func ExtractVisual(body string) (Visual, bool, error) {
	block, err := modelBlock(body)
	if err != nil {
		return nil, false, err
	}
	return ParseVisual([]byte(block.json))
}

// VisualSource keeps only the self-contained data document when saving a copy.
func VisualSource(body string) (string, error) {
	block, err := modelBlock(body)
	if err != nil {
		return "", ErrInvalid
	}
	if _, ok, e := ParseVisual([]byte(block.json)); !ok || e != nil {
		return "", ErrInvalid
	}
	return block.json, nil
}

func ParseVisual(raw []byte) (Visual, bool, error) {
	value, err := decodeData(raw, true)
	if err != nil && len(raw) <= 32768 {
		if repaired, end, e := modelObject(string(raw)); e == nil && strings.TrimSpace(string(raw[end:])) == "" {
			value, err = decodeData([]byte(repaired), true)
		}
	}
	if err != nil {
		return nil, false, err
	}
	root, ok := value.(map[string]any)
	if !ok || root["cove_ui"] != json.Number("2") {
		return nil, false, nil
	}
	nodes := map[string]Visual{}
	var visit func(any, int) bool
	visit = func(v any, depth int) bool {
		m, ok := v.(map[string]any)
		if !ok || len(nodes) >= 30 || depth > 6 {
			return false
		}
		kind := stringValue(m["type"])
		if _, provided := m["type"]; depth == 1 && !provided {
			kind = "Stack"
			m["type"] = kind
		}
		fields, ok := visualFields[kind]
		if !ok {
			return false
		}
		if depth == 1 {
			fields += " cove_ui fallback thread"
			if thread, exists := m["thread"]; exists && !id(thread) {
				return false
			}
			if f, exists := m["fallback"]; exists && !text(f) {
				return false
			}
		}
		if _, e := object(m, "type id title "+fields); e != nil {
			return false
		}
		if t, exists := m["title"]; exists && !visualText(t, 100) {
			return false
		}
		name := stringValue(m["id"])
		if _, exists := m["id"]; exists {
			if !id(name) || nodes[name] != nil {
				return false
			}
		} else {
			name = "@" + strconv.Itoa(len(nodes))
			m["id"] = name
		}
		nodes[name] = m
		switch kind {
		case "Stack", "Card", "Columns", "Form", "Grid", "Tabs", "Accordion", "Stepper", "Carousel":
			children, _ := m["children"].([]any)
			if len(children) == 0 || (kind == "Columns" && (len(children) < 2 || len(children) > 3)) {
				return false
			}
			paged := kind == "Tabs" || kind == "Accordion" || kind == "Carousel" || kind == "Stepper"
			if paged && (len(children) < 2 || len(children) > 8) {
				return false
			}
			for _, child := range children {
				if paged {
					entry, _ := child.(map[string]any)
					if !visualText(entry["title"], 48) || entry["type"] == "Action" {
						return false
					}
				}
				if kind == "Form" {
					field, _ := child.(map[string]any)
					switch field["type"] {
					case "TextInput", "Select", "Slider":
					default:
						return false
					}
				}
				if !visit(child, depth+1) {
					return false
				}
			}
		case "Text", "Letter":
			return text(m["content"])
		case "TextInput":
			value, exists := m["value"]
			return visualText(m["label"], 64) && (!exists || value == "" || visualText(value, 240))
		case "Select":
			options, _ := m["options"].([]any)
			if !visualText(m["label"], 64) || len(options) < 2 || len(options) > 10 {
				return false
			}
			seen := map[string]bool{}
			for _, o := range options {
				s := stringValue(o)
				if !visualText(s, 64) || seen[s] {
					return false
				}
				seen[s] = true
			}
			if _, exists := m["value"]; !exists {
				m["value"] = options[0]
			}
			return seen[stringValue(m["value"])]
		case "Formula":
			if unit, ok := m["unit"]; ok && !visualText(unit, 16) {
				return false
			}
			return visualText(m["label"], 64)
		case "Metric":
			return visualText(m["label"], 64) && identifier.MatchString(stringValue(m["source"]))
		case "Slider":
			lo, a := boundedInteger(m["min"])
			hi, b := boundedInteger(m["max"])
			n, c := boundedInteger(m["value"])
			return a && b && c && lo >= 0 && lo < hi && hi <= 1000000 && lo <= n && n <= hi && visualText(m["label"], 64)
		case "BudgetPlanner":
			items, _ := m["items"].([]any)
			if len(items) < 2 || len(items) > 12 || !currencyCode.MatchString(stringValue(m["currency"])) {
				return false
			}
			if limit, exists := m["limit"]; exists && (!visualAmount(limit) || m["limitFrom"] != nil) {
				return false
			}
			if from, exists := m["limitFrom"]; exists && !identifier.MatchString(stringValue(from)) {
				return false
			}
			labels := map[string]bool{}
			for _, item := range items {
				p, e := object(item, "label amount")
				label := stringValue(p["label"])
				if e != nil || !visualText(label, 64) || !visualAmount(p["amount"]) || labels[label] {
					return false
				}
				labels[label] = true
			}
		case "Projectile":
			for key, max := range map[string]int{"speed": 35, "angle": 85} {
				if val, exists := m[key]; exists {
					n, ok := boundedInteger(val)
					if !ok || n < 5 || n > max {
						return false
					}
				}
			}
		case "Flow":
			paths, _ := m["paths"].([]any)
			if len(paths) == 0 || len(paths) > 6 {
				return false
			}
			for _, path := range paths {
				steps, _ := path.([]any)
				if len(steps) < 2 || len(steps) > 7 {
					return false
				}
				for _, step := range steps {
					if !visualText(step, 42) {
						return false
					}
				}
			}
		case "Action":
			return identifier.MatchString(stringValue(m["target"]))
		default:
			if kind == "Chart" {
				if variant, exists := m["kind"]; exists {
					switch variant {
					case "line", "radar", "heatmap", "scatter", "sankey":
					default:
						return false
					}
				}
				if limit, exists := m["minFrom"]; exists && (!id(limit) || m["kind"] == nil) {
					return false
				}
			}
			if source, exists := m["source"]; exists {
				_, headers := m["headers"]
				_, rows := m["rows"]
				return !headers && !rows && m["kind"] == nil && id(source)
			}
			return visualRows(kind, m)
		}
		return true
	}
	if !visit(root, 1) {
		return nil, true, invalidAt("/visual", "invalid component or properties")
	}
	checked := map[string]bool{}
	for _, node := range nodes {
		if !validLink(nodes, node) || node["type"] == "Formula" && !validateFormula(node, nodes, checked) {
			return nil, true, invalidAt("/visual", "unknown or incompatible binding")
		}
	}
	return root, true, nil
}

func visualRows(kind string, m Visual) bool {
	rows, _ := m["rows"].([]any)
	if len(rows) < 2 || len(rows) > 24 {
		return false
	}
	headers, _ := m["headers"].([]any)
	cols := len(headers)
	switch kind {
	case "Ideas":
		cols = 2
		if len(rows) > 6 {
			return false
		}
	case "Agenda":
		cols = 3
		if len(rows) > 12 {
			return false
		}
	default:
		if cols < 2 || cols > 7 || kind == "StudyDeck" && cols != 2 || kind == "DecisionMatrix" && cols < 3 {
			return false
		}
		seen := map[string]bool{}
		for _, h := range headers {
			s := stringValue(h)
			if !visualText(s, 44) || seen[s] {
				return false
			}
			seen[s] = true
		}
	}
	lastEnd := -1
	titles := map[string]bool{}
	for _, row := range rows {
		cells, _ := row.([]any)
		if len(cells) != cols {
			return false
		}
		if kind == "Ideas" {
			name := stringValue(cells[0])
			if !visualText(name, 64) || titles[name] {
				return false
			}
			titles[name] = true
		}
		if kind == "Agenda" {
			start, a := boundedInteger(cells[0])
			end, b := boundedInteger(cells[1])
			if !a || !b || start < 0 || end <= start || end > 1439 || lastEnd >= 0 && start != lastEnd {
				return false
			}
			lastEnd = end
		}
		for i, c := range cells {
			if visualAmount(c) {
				cells[i] = string(c.(json.Number))
			}
			if !visualText(cells[i], 180) {
				return false
			}
		}
	}
	return true
}

// Bindings only read primitive controls or their derived values. Layouts
// and outputs are never valid inputs, so reference cycles cannot form.
func validLink(nodes map[string]Visual, n Visual) bool {
	src := nodes[stringValue(n["source"])]
	switch n["type"] {
	case "BudgetPlanner":
		return n["limitFrom"] == nil || nodes[stringValue(n["limitFrom"])]["type"] == "Slider"
	case "Chart":
		if from, ok := n["minFrom"]; ok && nodes[stringValue(from)]["type"] != "Slider" {
			return false
		}
		return n["source"] == nil || src["type"] == "BudgetPlanner"
	case "Metric":
		fields := map[string]string{"Slider": "value", "Select": "value", "TextInput": "value", "BudgetPlanner": "limit total remaining", "Projectile": "speed angle range peak"}
		for _, field := range strings.Fields(fields[stringValue(src["type"])]) {
			if field == n["field"] {
				return true
			}
		}
		return false
	case "Action":
		t := nodes[stringValue(n["target"])]
		if t == nil {
			return false
		}
		_, hasValue := n["value"]
		if n["action"] != "set" && hasValue {
			return false
		}
		switch n["action"] {
		case "set":
			v, ok := boundedInteger(n["value"])
			lo, _ := boundedInteger(t["min"])
			hi, _ := boundedInteger(t["max"])
			return t["type"] == "Slider" && ok && lo <= v && v <= hi
		case "fit":
			return t["type"] == "BudgetPlanner"
		case "reset":
			switch t["type"] {
			case "Action", "Text", "Letter", "Stack", "Columns", "Card", "Metric", "Formula", "Grid":
				return false
			}
			return true
		case "followUp", "canvas":
			switch t["type"] {
			case "Stack", "Columns", "Card", "Action", "Grid", "Tabs", "Accordion", "Stepper", "Carousel":
				return false
			}
			return true
		}
		return false
	}
	return true
}

// Summarize authored data only. Gestures and action targets stay in the view.
func visualHistory(node Visual) string {
	lines := []string{}
	if node["type"] != "Action" {
		if name := stringValue(node["id"]); id(name) {
			lines = append(lines, stringValue(node["type"])+" "+name)
		}
		for _, key := range []string{"thread", "title", "content", "kind", "min", "max", "source", "field", "minFrom", "limitFrom", "expr", "unit", "label", "currency", "limit", "items", "headers", "rows", "paths", "options", "speed", "angle", "value"} {
			if value, ok := node[key]; ok {
				if key == "thread" {
					lines = append(lines, "Visual thread "+stringValue(value))
					continue
				}
				if s, ok := value.(string); ok {
					lines = append(lines, s)
				} else {
					raw, _ := json.Marshal(value)
					lines = append(lines, key+" "+string(raw))
				}
			}
		}
	}
	children, _ := node["children"].([]any)
	for _, child := range children {
		lines = append(lines, visualHistory(child.(map[string]any)))
	}
	return strings.Join(lines, "\n")
}
