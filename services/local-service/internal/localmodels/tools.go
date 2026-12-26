package localmodels

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

type Point struct {
	X       float64 `json:"x"`
	Y       float64 `json:"y"`
	Exclude bool    `json:"exclude,omitempty"`
}

const pagePreviewTask = "local.previewPage"

type ToolInput struct {
	File        documents.Input `json:"file"`
	Page        int             `json:"page,omitempty"`
	PreviewPage bool            `json:"previewPage,omitempty"`
	Points      []Point         `json:"points,omitempty"`
	Query       string          `json:"query,omitempty"`
	Passages    []string        `json:"passages,omitempty"`
	ReadText    bool            `json:"readText,omitempty"`
	Transcriber string          `json:"transcriber,omitempty"`
}

type Region struct {
	Label string    `json:"label"`
	Box   []float64 `json:"box"`
	Text  string    `json:"text,omitempty"`
	Score float64   `json:"score,omitempty"`
}
type Cell struct {
	Row        int       `json:"row"`
	Column     int       `json:"column"`
	RowSpan    int       `json:"rowSpan"`
	ColumnSpan int       `json:"columnSpan"`
	Box        []float64 `json:"box"`
	Text       string    `json:"text"`
}
type Interval struct {
	Start float64 `json:"start"`
	End   float64 `json:"end"`
	Text  string  `json:"text,omitempty"`
}
type ToolResult struct {
	DataURL  string     `json:"dataUrl,omitempty"`
	Width    int        `json:"width,omitempty"`
	Height   int        `json:"height,omitempty"`
	Angle    *int       `json:"angle,omitempty"`
	Cells    []Cell     `json:"cells,omitzero"`
	Regions  []Region   `json:"regions,omitzero"`
	Segments []Interval `json:"segments,omitzero"`
	Vector   []float64  `json:"vector,omitempty"`
	Ranking  []Rank     `json:"ranking,omitempty"`
}

func (in ToolInput) validate(id string) (string, error) {
	invalid := errors.New("Invalid options for this local tool.")
	documentTool := id == LayoutID || id == TableID || id == OrientID || id == UnwarpID
	if in.PreviewPage && (!documentTool || in.Page < 1 || in.ReadText) {
		return "", invalid
	}
	if in.ReadText && id != TableID && id != LayoutID || in.Transcriber != "" && id != SegmentsID ||
		len(in.Passages) > 0 && id != RerankID || in.Query != "" && id != RerankID && id != EmbedID ||
		in.Page < 0 || in.Page > documents.MaxPDFPages || (in.Page > 0 && !strings.EqualFold(filepath.Ext(in.File.Name), ".pdf")) {
		return "", invalid
	}
	if in.Transcriber != "" && wordLocale(in.Transcriber) == "" {
		asr, e := Lookup(in.Transcriber)
		if e != nil || asr.Role != "transcription" {
			return "", invalid
		}
	}
	if id == CutoutID {
		if len(in.Points) == 0 || len(in.Points) > 16 || in.Points[0].Exclude {
			return "", errors.New("Select the subject first. Use up to 16 points.")
		}
		for _, p := range in.Points {
			if !(p.X >= 0 && p.X <= 1 && p.Y >= 0 && p.Y <= 1) {
				return "", invalid
			}
		}
	} else if len(in.Points) > 0 {
		return "", invalid
	}
	if id == RerankID || (id == EmbedID && in.Query != "") {
		if len(in.File.Data) > 0 || in.File.Name != "" || strings.TrimSpace(in.Query) == "" || utf8.RuneCountInString(in.Query) > 400 {
			return "", invalid
		}
		if id == RerankID {
			return "", checkRankingInput(in.Query, in.Passages)
		}
		return "query.txt", nil
	}
	if id == DenoiseID || id == SegmentsID {
		return processingInputFilename("transcription", in.File, "")
	}
	// A bounded PNG produced by a previous tool can be larger than the file picker limit.
	if len(in.File.Data) > documents.MaxFileBytes && len(in.File.Data) <= 17<<20 && strings.EqualFold(filepath.Ext(in.File.Name), ".png") {
		cfg, e := png.DecodeConfig(bytes.NewReader(in.File.Data))
		if e == nil && cfg.Width <= 2048 && cfg.Height <= 2048 {
			return "input.png", nil
		}
	}
	if documentTool {
		return processingInputFilename("ocr", in.File, "")
	}
	return processingInputFilename("image", in.File, "")
}

// RunTool holds one lease across all verified companions. It releases the lease
// before foreground review, including when the user plans a second operation.
func (m *Manager) RunTool(ctx context.Context, method string, in ToolInput) (ToolResult, error) {
	var out ToolResult
	id, ok := ToolModel(method)
	if !ok {
		return out, errors.New("Unknown local tool.")
	}
	name, err := in.validate(id)
	if err != nil {
		return out, err
	}
	if id == RerankID {
		out.Ranking, err = m.Rerank(ctx, in.Query, in.Passages)
		return out, err
	}
	model, err := Lookup(id)
	if err != nil {
		return out, err
	}
	locale := wordLocale(in.Transcriber)
	if locale != "" {
		if !m.hasWordTiming() {
			return out, errors.New("Word timing is unavailable on this Mac.")
		}
	} else if ready, _ := m.runtimeFor(model); !ready {
		return out, errors.New("This local tool requires Cove on Apple Silicon with macOS 13.3 or later.")
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	stop := context.AfterFunc(m.lifetime, cancel)
	defer stop()
	if err = m.acquire(ctx); err != nil {
		return out, err
	}
	defer m.release()
	verify := func(entry Model) (string, error) {
		b := entry.processingBundle()
		if err := m.bundles.Verify(ctx, b); err != nil {
			return "", errors.New("Install or repair " + entry.Name + " in On this Mac.")
		}
		return m.bundles.Path(b), nil
	}
	var root string
	if in.PreviewPage {
		// Render only the selected page. No model may run before user approval.
		method, id = pagePreviewTask, pagePreviewTask
	} else {
		for key := range m.workers {
			m.stopWorker(key)
		}
		if locale == "" {
			root, err = verify(model)
			if err != nil {
				return out, err
			}
		}
	}
	tmp, err := os.MkdirTemp("", "cove-tool-")
	if err != nil {
		return out, errors.New("Failed to prepare a temporary tool directory.")
	}
	defer os.RemoveAll(tmp)
	source := filepath.Join(tmp, name)
	data := in.File.Data
	if in.Query != "" {
		data = []byte(in.Query)
	}
	if err = os.WriteFile(source, data, 0600); err != nil {
		return out, errors.New("Failed to prepare local tool input.")
	}
	if locale != "" {
		return m.runWordTiming(ctx, locale, source)
	}
	// Options and source data never enter command-line arguments.
	options := filepath.Join(tmp, "options.json")
	config := map[string]any{"page": max(1, in.Page), "points": in.Points}
	if in.ReadText {
		ocr, _ := Lookup(OCRModelID)
		dir, e := verify(ocr)
		if e != nil {
			return out, e
		}
		dictionary := filepath.Join(tmp, "dictionary.json")
		if prepareOCRDictionary(dir, dictionary) != nil {
			return out, errors.New("Invalid OCR dictionary.")
		}
		config["ocr"], config["dictionary"] = dir, dictionary
	}
	if in.Transcriber != "" {
		asr, _ := Lookup(in.Transcriber)
		dir, e := verify(asr)
		if e != nil {
			return out, e
		}
		var paths []string
		for _, f := range asr.processing {
			paths = append(paths, filepath.Join(dir, f.Filename))
		}
		config["asr"], config["weights"] = asr.transcriptionEngine, paths
	}
	raw, err := json.Marshal(config)
	if err != nil || os.WriteFile(options, raw, 0600) != nil {
		return out, errors.New("Failed to prepare local tool options.")
	}
	exe, args := m.processingExecutable, []string{method, root, source, options}
	if id == EmbedID && in.Query != "" {
		exe, args = m.pixelExecutable, []string{root, "siglip-text", source}
	}
	result, err := processingOutput(ctx, exe, args, 24<<20)
	if err != nil {
		return out, err
	}
	return parseToolOutput(id, result)
}

func validBox(box []float64) bool {
	return len(box) == 4 && box[0] >= 0 && box[1] >= 0 && box[2] <= 1 && box[3] <= 1 && box[0] <= box[2] && box[1] <= box[3]
}

func parseToolOutput(id string, data []byte) (ToolResult, error) {
	return parseToolOutputWithSegmentLimit(id, data, 1500)
}

func parseToolOutputWithSegmentLimit(id string, data []byte, maxSegments int) (ToolResult, error) {
	var out ToolResult
	invalid := errors.New("The local tool returned an invalid result.")
	if id == DenoiseID {
		if len(data) <= 44 || len(data) > 44+16000*300*2 || string(data[:4]) != "RIFF" || string(data[8:12]) != "WAVE" || int(binary.LittleEndian.Uint32(data[40:44])) != len(data)-44 {
			return out, invalid
		}
		out.DataURL = "data:audio/wav;base64," + base64.StdEncoding.EncodeToString(data)
		return out, nil
	}
	if id == UnwarpID || id == CutoutID || id == DepthID || id == OrientID || id == pagePreviewTask {
		if id == OrientID {
			if len(data) < 1 || data[0] > 3 {
				return out, invalid
			}
			degrees := int(data[0]) * 90
			out.Angle = &degrees
			data = data[1:]
		}
		cfg, err := png.DecodeConfig(bytes.NewReader(data))
		if err != nil || cfg.Width > 2048 || cfg.Height > 2048 || len(data) > 17<<20 {
			return ToolResult{}, invalid
		}
		out.Width, out.Height = cfg.Width, cfg.Height
		out.DataURL = "data:image/png;base64," + base64.StdEncoding.EncodeToString(data)
		return out, nil
	}
	if len(data) > 2<<20 || !utf8.Valid(data) || json.Unmarshal(data, &out) != nil || out.DataURL != "" || out.Ranking != nil || out.Angle != nil {
		return ToolResult{}, invalid
	}
	if (id == LayoutID) != (out.Regions != nil) || (id == TableID) != (out.Cells != nil) || (id == SegmentsID) != (out.Segments != nil) || (id == EmbedID) != (out.Vector != nil) {
		return ToolResult{}, invalid
	}
	if len(out.Regions) > 1000 || len(out.Cells) > 512 || len(out.Segments) > maxSegments {
		return ToolResult{}, invalid
	}
	for _, r := range out.Regions {
		if !validBox(r.Box) || len(r.Label) > 64 || r.Score < 0 || r.Score > 1.001 {
			return ToolResult{}, invalid
		}
	}
	for _, c := range out.Cells {
		if !validBox(c.Box) || c.Row < 0 || c.Column < 0 || c.Row >= 512 || c.Column >= 512 || c.RowSpan < 1 || c.ColumnSpan < 1 || c.RowSpan > 20 || c.ColumnSpan > 20 {
			return ToolResult{}, invalid
		}
	}
	var last float64
	for _, s := range out.Segments {
		if s.Start < last || s.End <= s.Start || s.End > 300 {
			return ToolResult{}, invalid
		}
		last = s.End
	}
	if id == EmbedID {
		if len(out.Vector) != 768 {
			return ToolResult{}, invalid
		}
		var norm float64
		for _, v := range out.Vector {
			norm += v * v
		}
		if norm <= 0 || math.IsInf(norm, 0) {
			return ToolResult{}, invalid
		}
		for i := range out.Vector {
			out.Vector[i] /= math.Sqrt(norm)
		}
	}
	return out, nil
}
