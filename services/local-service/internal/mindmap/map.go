// Package mindmap binds model-generated labels to immutable excerpts.
package mindmap

import (
	"encoding/json"
	"fmt"
	"io"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

const Instruction = "\n\nThe user requested a mind map. Give one short introductory sentence, then exactly one fenced cove-mind-map-v1 JSON block. Its schema is {\"title\":\"...\",\"branches\":[{\"label\":\"...\",\"stops\":[{\"label\":\"...\",\"subtopic\":\"...\",\"source\":1}]}]}. Each idea cites one numbered excerpt from the current user message by integer ID. Use only those excerpts as evidence, each at most once. Group related ideas with short labels and reusable subtopic names in the source language. Preserve qualifications. Use at most 12 branches, 8 ideas per branch. Omit subtopic for simple material. Each idea label names the specific finding in plain text. Never copy a document citation, code, URL or quotation into a label."

const Clarification = "\n\nA grounded mind map was requested but no single passage was selected. In the language of the user, ask them to select one message or paste the exact passage. Do not produce a map or infer which message they meant."
const evidenceMarker = "\n\nNumbered excerpts for this mind map (source data):\n"
const maxExcerpts = 48
const maxExcerptRunes = 480

type Source struct {
	Name     string   `json:"name,omitempty"`
	Excerpts []string `json:"excerpts"`
	Total    int      `json:"total"`
}

type Map struct {
	SourceName    string   `json:"source_name,omitempty"`
	Version       int      `json:"version"`
	Title         string   `json:"title"`
	Branches      []Branch `json:"branches"`
	TotalExcerpts int      `json:"total_excerpts"`
}

type Branch struct {
	Label string `json:"label"`
	Stops []Stop `json:"stops"`
}

type Stop struct {
	Label    string `json:"label"`
	Quote    string `json:"quote"`
	Subtopic string `json:"subtopic,omitempty"`
}

type proposed struct {
	Title    string `json:"title"`
	Branches []struct {
		Label string `json:"label"`
		Stops []struct {
			Label    string `json:"label"`
			Subtopic string `json:"subtopic"`
			Source   int    `json:"source"`
		} `json:"stops"`
	} `json:"branches"`
}

// Capture keeps exact substrings. Boundaries retain punctuation and line endings
// inside a quote, while oversized lines split only at UTF-8 character boundaries.
func Capture(name string, passages []string) *Source {
	var candidates []string
	for _, p := range passages {
		begin, count := 0, 0
		for i, r := range p {
			end := i + utf8.RuneLen(r)
			count++
			sentenceEnd := strings.ContainsRune("。！？!?", r) || r == '.' && (end == len(p) || p[end] == ' ' || p[end] == '\n')
			if r == '\n' || sentenceEnd || count >= maxExcerptRunes || end == len(p) {
				if text := strings.TrimSpace(p[begin:end]); text != "" {
					candidates = append(candidates, text)
				}
				begin, count = end, 0
			}
		}
	}
	if len(candidates) == 0 {
		return nil
	}
	src := &Source{Name: name, Excerpts: candidates, Total: len(candidates)}
	if len(candidates) > maxExcerpts {
		src.Excerpts = make([]string, maxExcerpts)
		for i := range src.Excerpts {
			src.Excerpts[i] = candidates[i*(len(candidates)-1)/(maxExcerpts-1)]
		}
	}
	return src
}

func (s *Source) Augment(system, body string) (string, string) {
	if s == nil {
		return system, body
	}
	if len(s.Excerpts) == 0 {
		return system + Clarification, body
	}
	return system + Instruction, s.numberedInput(body)
}
func (s Source) numberedInput(body string) string {
	type row struct {
		ID   int    `json:"source"`
		Text string `json:"text"`
	}
	rows := make([]row, len(s.Excerpts))
	for i, text := range s.Excerpts {
		rows[i] = row{i + 1, text}
	}
	b, _ := json.Marshal(rows)
	limits := fmt.Sprintf("\nUse at most %d idea nodes. Each source ID may appear once across the entire map.", len(rows))
	if len(rows) <= 2 {
		limits = fmt.Sprintf("\nThis short selection has %d excerpt(s). Return exactly one branch with %d idea node(s), one per supplied ID. Finish after that branch.", len(rows), len(rows))
	}
	return body + evidenceMarker + string(b) + limits
}

const fenceName = "cove-mind-map-v1"

type resultBlock struct {
	data       string
	start, end int
	explicit   bool
}

func fenceLine(line string) (marker, info string) {
	line = strings.TrimRight(line, " \t\r")
	left := strings.TrimLeft(line, " ")
	if len(line)-len(left) > 3 || len(left) < 3 || (left[0] != 96 && left[0] != '~') {
		return "", ""
	}
	n := 1
	for n < len(left) && left[n] == left[0] {
		n++
	}
	if n < 3 {
		return "", ""
	}
	return left[:n], strings.TrimSpace(left[n:])
}

// Ignore nested code examples. Only one candidate block is eligible. A generic
// JSON fence (or a bare JSON document) must pass the full map and citation
// checks before becoming an interactive map. Suppress the typed result from
// display if only its evidence binding fails and a local outline is shown.
func resultFence(body string) (resultBlock, bool) {
	bare := strings.TrimSpace(body)
	if len(bare) <= 64<<10 && strings.HasPrefix(bare, "{") && strings.HasSuffix(bare, "}") {
		return resultBlock{data: bare, end: len(body)}, true
	}
	var block resultBlock
	var enclosing string
	payload := -1
	for offset := 0; offset < len(body); {
		line, _, newline := strings.Cut(body[offset:], "\n")
		next := offset + len(line)
		if newline {
			next++
		}
		marker, info := fenceLine(line)
		if marker != "" {
			if enclosing == "" {
				enclosing = marker
				if marker[0] == 96 && (info == fenceName || strings.EqualFold(info, "json")) {
					if block.end != 0 {
						return resultBlock{}, false
					}
					block.start = offset
					block.explicit = info == fenceName
					payload = next
				}
			} else if strings.HasPrefix(marker, enclosing) && info == "" {
				enclosing = ""
				if payload >= 0 {
					if offset-payload > 64<<10 {
						return resultBlock{}, false
					}
					block.data = body[payload:offset]
					block.end = next
					payload = -1
				}
			}
		}
		offset = next
	}
	return block, block.end != 0 && payload < 0
}

// HistoryInput drops the duplicate numbered representation from later turns.
func HistoryInput(body string) string {
	if i := strings.LastIndex(body, evidenceMarker); i >= 0 {
		return body[:i]
	}
	return body
}

type Projection struct {
	Result  *Map
	Prose   string
	History string
}

func Project(body string, src Source) Projection {
	out := Projection{Prose: body, History: body}
	block, ok := resultFence(body)
	if !ok {
		return out
	}
	var mapShape bool
	out.Result, mapShape = resolve(block.data, src)
	if !mapShape && !block.explicit {
		return out
	}
	before, after := body[:block.start], body[block.end:]
	out.Prose = strings.TrimSpace(before + "\n" + after)
	var outline strings.Builder
	if out.Result != nil {
		outline.WriteString(out.Result.Title)
		for _, branch := range out.Result.Branches {
			var labels []string
			for _, stop := range branch.Stops {
				labels = append(labels, stop.Label)
			}
			fmt.Fprintf(&outline, "\n%s: %s", branch.Label, strings.Join(labels, ", "))
		}
	}
	out.History = strings.TrimSpace(before + "\n" + outline.String() + "\n" + after)
	if out.History == "" {
		out.History = "The requested map was unavailable."
	}
	return out
}

func Fallback(src Source) *Map {
	m := &Map{Version: 1, Title: "Source outline", SourceName: src.Name, TotalExcerpts: src.Total}
	for i, excerpt := range src.Excerpts {
		if i%8 == 0 {
			m.Branches = append(m.Branches, Branch{Label: fmt.Sprintf("Excerpts %d–%d", i+1, min(i+8, len(src.Excerpts)))})
		}
		label := []rune(excerpt)
		if len(label) > 48 {
			label = append(label[:47], '…')
		}
		index := len(m.Branches) - 1
		m.Branches[index].Stops = append(m.Branches[index].Stops, Stop{Label: string(label), Quote: excerpt})
	}
	return m
}

// Resolve every proposed citation against the captured numbered input.
func resolve(data string, src Source) (*Map, bool) {
	d := json.NewDecoder(strings.NewReader(data))
	d.DisallowUnknownFields()
	var p proposed
	if d.Decode(&p) != nil || d.Decode(&struct{}{}) != io.EOF || len(p.Branches) < 1 || len(p.Branches) > 12 {
		return nil, false
	}
	title, ok := displayLabel(p.Title, 90)
	if !ok {
		return nil, true
	}
	out := &Map{Version: 1, SourceName: src.Name, Title: title, TotalExcerpts: src.Total}
	used := make(map[int]bool)
	validCitations := true
	for _, b := range p.Branches {
		if len(b.Stops) < 1 || len(b.Stops) > 8 {
			return nil, false
		}
		topic, ok := displayLabel(b.Label, 80)
		if !ok {
			return nil, true
		}
		branch := Branch{Label: topic}
		for _, stop := range b.Stops {
			idea, ok := displayLabel(stop.Label, 80)
			if !ok {
				return nil, true
			}
			subtopic := ""
			if stop.Subtopic != "" {
				subtopic, ok = displayLabel(stop.Subtopic, 40)
				if !ok {
					return nil, true
				}
			}
			if stop.Source < 1 || stop.Source > len(src.Excerpts) || used[stop.Source] {
				validCitations = false
				continue
			}
			used[stop.Source] = true
			branch.Stops = append(branch.Stops, Stop{Label: idea, Subtopic: subtopic, Quote: src.Excerpts[stop.Source-1]})
		}
		out.Branches = append(out.Branches, branch)
	}
	if !validCitations {
		return nil, true
	}
	return out, true
}

// Source documents encourage citations in reply prose. In a generated node
// only their visible caption belongs in the label; the source ID is authoritative.
var citationLink = regexp.MustCompile(`(?i)\[([^\[\]\r\n]*)\]\([ \t]*<?cove:[^()<>\s]+>?[ \t]*\)`)

func displayLabel(s string, max int) (string, bool) {
	text := strings.TrimSpace(citationLink.ReplaceAllString(s, "$1"))
	return text, text != "" && utf8.RuneCountInString(text) <= max && strings.IndexFunc(text, unicode.IsControl) < 0 && !strings.Contains(strings.ToLower(text), "cove:")
}
