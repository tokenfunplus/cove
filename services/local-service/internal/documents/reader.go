package documents

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
)

var pageWorker = make(chan struct{}, 1)

// ReadPage uses page zero for Vision OCR and one-based page numbers for PDFKit.
func ReadPage(ctx context.Context, data []byte, page int) (json.RawMessage, error) {
	if len(data) == 0 || len(data) > MaxFileBytes || page < 0 || page > MaxPDFPages || (page > 0 && !bytes.HasPrefix(data, []byte("%PDF-"))) {
		return nil, invalid("Invalid reader input.")
	}
	if page == 0 {
		if _, err := ParsePNG(ctx, Input{Name: "Image.png", Data: data}); err != nil {
			return nil, err
		}
	}
	select {
	case pageWorker <- struct{}{}:
		defer func() { <-pageWorker }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	path, err := os.Executable()
	if err != nil {
		return nil, err
	}
	cmd := exec.CommandContext(ctx, filepath.Join(filepath.Dir(path), "cove-reader"), strconv.Itoa(page))
	cmd.Env = []string{"PATH=/usr/bin:/bin"}
	cmd.Stdin = bytes.NewReader(data)
	output, err := cmd.Output()
	if err != nil || len(output) > 12<<20 || !json.Valid(output) {
		return nil, invalid("Page processing failed.")
	}
	return json.RawMessage(output), nil
}
