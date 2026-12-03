package documents

import (
	"bytes"
	"context"
	"fmt"
	"path"
	"strings"
	"unicode"
	"unicode/utf8"
)

const OCRExtractionVersion = "cove-ppocrv6-small-v1"

// FromOCR preserves scanned originals and their page numbers for local indexing.
func FromOCR(ctx context.Context, input Input, pages []string) (Prepared, error) {
	snapshot, err := inputSnapshot(ctx, input)
	if err != nil {
		return Prepared{}, err
	}
	if !strings.EqualFold(path.Ext(snapshot.Name), ".pdf") || len(pages) < 1 || len(pages) > MaxPDFPages {
		return Prepared{}, invalid("Choose a scanned PDF of up to 50 pages.")
	}
	snapshot.MediaType, snapshot.ExtractionVersion = pdfMediaType, OCRExtractionVersion
	for i, page := range pages {
		if err := ctx.Err(); err != nil {
			return Prepared{}, err
		}
		page = strings.TrimSpace(strings.Map(func(r rune) rune {
			if unicode.IsControl(r) && r != '\n' && r != '\t' {
				return -1
			}
			return r
		}, page))
		if page == "" {
			continue
		}
		snapshot.Characters += utf8.RuneCountInString(page)
		if snapshot.Characters > MaxTextCharacters {
			return Prepared{}, invalid("A file may contain at most 60,000 extracted characters. Split it into smaller files.")
		}
		snapshot.Sections = append(snapshot.Sections, Section{ID: fmt.Sprintf("P%d", i+1), Text: page})
	}
	if snapshot.Characters == 0 {
		return Prepared{}, invalid("No text was recognized in this PDF.")
	}
	return Prepared{Snapshot: snapshot, Data: bytes.Clone(input.Data)}, nil
}
