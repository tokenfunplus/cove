package interactive

import "encoding/json"

// Expressions are prefix arrays with fixed arities. Cycles are rejected even
// through a branch that would be inactive with the initial parameter values.
func validateFormula(node Visual, nodes map[string]Visual, checked map[string]bool) bool {
	name := stringValue(node["id"])
	if done, exists := checked[name]; exists {
		return done
	}
	checked[name] = false
	left := 64
	var visit func(any, int) bool
	visit = func(expr any, depth int) bool {
		left--
		if left < 0 || depth > 6 {
			return false
		}
		switch e := expr.(type) {
		case json.Number:
			return visualAmount(e)
		case string:
			if !id(e) {
				return false
			}
			switch nodes[e]["type"] {
			case "Slider":
				return true
			case "Formula":
				return validateFormula(nodes[e], nodes, checked)
			}
		case []any:
			if len(e) < 2 {
				return false
			}
			switch e[0] {
			case "is":
				if len(e) != 3 || !id(e[1]) {
					return false
				}
				options, _ := nodes[stringValue(e[1])]["options"].([]any)
				for _, o := range options {
					if o == e[2] {
						return true
					}
				}
				return false
			case "if":
				if len(e) != 4 {
					return false
				}
			case "round", "abs":
				if len(e) != 2 {
					return false
				}
			case "add", "sub", "mul", "div", "pow", "gt", "lt", "eq", "min", "max":
				if len(e) != 3 {
					return false
				}
			default:
				return false
			}
			for _, arg := range e[1:] {
				if !visit(arg, depth+1) {
					return false
				}
			}
			return true
		}
		return false
	}
	checked[name] = visit(node["expr"], 0)
	return checked[name]
}
