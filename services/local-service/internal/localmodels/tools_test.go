package localmodels

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

func TestToolBoundary(t *testing.T) {
	pdf := documents.Input{Name: "sample.pdf", Data: []byte("%PDF-1.4")}
	if name, err := (ToolInput{File: pdf, Page: 2, PreviewPage: true}).validate(TableID); err != nil || name != "input.pdf" {
		t.Fatal("valid page preview rejected")
	}
	if _, ok := ToolModel(pagePreviewTask); ok {
		t.Fatal("page preview must use the original tool grant")
	}
	for _, tc := range []struct {
		id    string
		input ToolInput
	}{
		{RerankID, ToolInput{Query: "query", Passages: make([]string, 21)}},
		{RerankID, ToolInput{Query: "query", Passages: []string{" "}}},
		{RerankID, ToolInput{Query: "query", Passages: []string{"a"}, ReadText: true}},
		{EmbedID, ToolInput{Query: "query", File: documents.Input{Name: "extra.jpg"}}},
		{CutoutID, ToolInput{Points: []Point{{X: 2}}}},
		{SegmentsID, ToolInput{Transcriber: ChatID}},
		{TableID, ToolInput{File: pdf, PreviewPage: true}},
		{TableID, ToolInput{File: pdf, Page: 1, PreviewPage: true, ReadText: true}},
		{EmbedID, ToolInput{File: pdf, Page: 1, PreviewPage: true}},
		{OrientID, ToolInput{File: pdf, Page: 51, PreviewPage: true}},
		{TableID, ToolInput{File: documents.Input{Name: "p.pdf", Data: []byte("%PDF-1.4")}, Page: 51}},
	} {
		if _, err := tc.input.validate(tc.id); err == nil {
			t.Fatal("unexpected input accepted", tc.id)
		}
	}
	for _, tc := range []struct{ id, data string }{
		{TableID, `{"cells":[{"rowSpan":1,"columnSpan":1,"box":[0,0,1,2]}]}`},
		{LayoutID, `{"cells":[]}`},
		{LayoutID, `{"regions":[],"dataUrl":"foreign"}`},
		{EmbedID, `{"vector":[0]}`},
		{SegmentsID, `{"segments":[{"start":1,"end":0}]}`},
	} {
		if _, e := parseToolOutput(tc.id, []byte(tc.data)); e == nil {
			t.Fatal("invalid tool result accepted", tc.id)
		}
	}
	if _, err := decodeRanks(strings.NewReader(`{"results":[{"index":0,"relevance_score":0.5},{"index":0,"relevance_score":0.4}]}`), 2); err == nil {
		t.Fatal("duplicate rank")
	}
	for _, m := range toolModels {
		if IsChatModel(m.ID) || m.Bytes > 3_000_000_000 || len(m.Revision) != 40 {
			t.Error(m.ID)
		}
	}
}

func testToolFile(t *testing.T, result ToolResult, name string) documents.Input {
	t.Helper()
	_, body, ok := strings.Cut(result.DataURL, ",")
	data, e := base64.StdEncoding.DecodeString(body)
	if !ok || e != nil {
		t.Fatal("invalid media")
	}
	return documents.Input{Name: name, Data: data}
}

// COVE_TEST_TOOL_ASSETS contains <model ID>/<artifact basename> for the ten
// models. Optional PP-OCRv6, Whisper Tiny and a speech.wav exercise companions.
func TestRealLocalTools(t *testing.T) {
	assets := os.Getenv("COVE_TEST_TOOL_ASSETS")
	if assets == "" {
		t.Skip("set COVE_TEST_TOOL_ASSETS to run the offline native tool suite")
	}
	root := t.TempDir()
	t.Setenv("COVE_DATA_DIR", root)
	m := New(root, DefaultRuntime("unused"))
	defer m.Close()
	available := append([]Model{}, toolModels...)
	for _, a := range []Model{paddleOCR, whisperTiny} {
		if _, e := os.Stat(filepath.Join(assets, a.ID)); e == nil {
			available = append(available, a)
		}
	}
	for _, model := range available {
		m.client = &http.Client{Transport: downloadTransport(func(req *http.Request) (*http.Response, error) {
			var filename string
			if model.ID == RerankID && req.URL.String() == model.URL {
				filename = model.Filename
			}
			for _, asset := range model.processing {
				if asset.url == req.URL.String() {
					filename = asset.Filename
				}
			}
			if filename == "" {
				return nil, fmt.Errorf("unexpected download")
			}
			f, err := os.Open(filepath.Join(assets, model.ID, filename))
			if err != nil {
				return nil, err
			}
			return &http.Response{StatusCode: 200, Body: f}, nil
		})}
		if err := m.Install(model.ID); err != nil {
			t.Fatal(model.ID, err)
		}
		m.mu.Lock()
		done := m.jobs[model.ID].done
		m.mu.Unlock()
		select {
		case <-done:
		case <-time.After(time.Minute):
			t.Fatal("install timeout")
		}
		if !m.Installed(model.ID) {
			t.Fatal("failed verification", model.ID)
		}
	}
	run := func(t *testing.T, method string, in ToolInput) ToolResult {
		t.Helper()
		out, err := m.RunTool(t.Context(), "local."+method, in)
		if err != nil {
			t.Fatal(method, err)
		}
		return out
	}
	makeImage := func(table bool) documents.Input {
		img := image.NewRGBA(image.Rect(0, 0, 488, 488))
		for y := 0; y < 488; y++ {
			for x := 0; x < 488; x++ {
				c := color.RGBA{250, 250, 250, 255}
				if table {
					if x >= 4 && x <= 484 && y >= 4 && y <= 244 && ((y-4)%60 < 2 || (x-4)%160 < 2 || ((y-4)%60 >= 24 && (y-4)%60 < 36 && (x-4)%160 > 16 && (x-4)%160 < 92 && x%10 < 7)) {
						c = color.RGBA{0, 0, 0, 255}
					}
				} else if (x-244)*(x-244)+(y-244)*(y-244) < 120*120 {
					c = color.RGBA{240, 20, 20, 255}
				}
				img.SetRGBA(x, y, c)
			}
		}
		var data bytes.Buffer
		if err := png.Encode(&data, img); err != nil {
			t.Fatal(err)
		}
		return documents.Input{Name: "fixture.png", Data: data.Bytes()}
	}
	grid, disk := makeImage(true), makeImage(false)
	t.Run("pages", func(t *testing.T) {
		out := run(t, "orient", ToolInput{File: grid})
		if out.Angle == nil || *out.Angle%90 != 0 {
			t.Fatal("missing rotation")
		}
		flat := run(t, "unwarp", ToolInput{File: testToolFile(t, out, "upright.png")})
		layout := run(t, "layout", ToolInput{File: testToolFile(t, flat, "flat.png"), ReadText: m.Installed(OCRModelID)})
		if layout.Regions == nil {
			t.Fatal("layout missing")
		}
		table := run(t, "table", ToolInput{File: grid, ReadText: m.Installed(OCRModelID)})
		if len(table.Cells) != 12 || table.Cells[11].Row != 3 || table.Cells[11].Column != 2 {
			t.Fatalf("unexpected table shape, %d cells", len(table.Cells))
		}
	})
	t.Run("photo", func(t *testing.T) {
		out := run(t, "cutout", ToolInput{File: disk, Points: []Point{{X: .5, Y: .5}}})
		photo := testToolFile(t, out, "subject.png")
		img, e := png.Decode(bytes.NewReader(photo.Data))
		if e != nil {
			t.Fatal(e)
		}
		_, _, _, center := img.At(244, 244).RGBA()
		_, _, _, corner := img.At(1, 1).RGBA()
		if center == 0 || corner > 0 {
			t.Fatal("invalid subject mask")
		}
		if depth := run(t, "depth", ToolInput{File: photo}); depth.Width != 488 || depth.Height != 488 {
			t.Fatal("wrong depth shape")
		}
		v := run(t, "embed", ToolInput{File: disk}).Vector
		score := func(text string) float64 {
			q := run(t, "embed", ToolInput{Query: text}).Vector
			var dot float64
			for i := range v {
				dot += v[i] * q[i]
			}
			return dot
		}
		if score("a red circle") <= score("a city skyline") {
			t.Fatal("unexpected image and text ordering")
		}
	})
	t.Run("audio", func(t *testing.T) {
		wav, err := os.ReadFile(filepath.Join(assets, "speech.wav"))
		if err != nil {
			wav = make([]byte, 44+32000)
			copy(wav, "RIFF")
			copy(wav[8:], "WAVEfmt ")
			copy(wav[36:], "data")
			for offset, v := range map[int]uint32{4: 32036, 16: 16, 20: 65537, 24: 16000, 28: 32000, 32: 1048578, 40: 32000} {
				binary.LittleEndian.PutUint32(wav[offset:], v)
			}
		}
		clean := run(t, "denoise", ToolInput{File: documents.Input{Name: "input.wav", Data: wav}})
		request := ToolInput{File: testToolFile(t, clean, "clean.wav")}
		if m.Installed(whisperTiny.ID) {
			request.Transcriber = whisperTiny.ID
		}
		speech := run(t, "segments", request)
		if err != nil && len(speech.Segments) != 0 {
			t.Fatal("speech in silence")
		}
		if err == nil && (len(speech.Segments) == 0 || (request.Transcriber != "" && speech.Segments[0].Text == "")) {
			t.Fatal("speech missing")
		}
	})
	t.Run("rerank", func(t *testing.T) {
		out := run(t, "rerank", ToolInput{Query: "When is the ferry?", Passages: []string{"A yellow flower.", "The ferry leaves at 10 am.", "A red bicycle."}})
		if len(out.Ranking) != 3 || out.Ranking[0].Index != 1 {
			t.Fatal("wrong passage order")
		}
	})
	for _, model := range available {
		if err := m.Remove(t.Context(), model.ID); err != nil || m.Installed(model.ID) {
			t.Fatal("failed removal", model.ID)
		}
	}
}
