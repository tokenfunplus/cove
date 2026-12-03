package chat

import (
	"context"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

func TestScanPDFNormalizesFilenameBeforeChoosingOCR(t *testing.T) {
	service := NewService(nil, nil, nil)
	service.SetDocumentParser(func(context.Context, documents.Input) (documents.Prepared, error) {
		t.Fatal("PDF was dispatched to the ordinary document parser")
		return documents.Prepared{}, nil
	})
	// An unconfigured model manager identifies the OCR path without model weights.
	_, err := service.scanPDF(context.Background(), documents.Input{Name: " scan.PDF "})
	if err == nil || err.Error() != "Local file processing is unavailable." {
		t.Fatalf("unexpected OCR dispatch result: %v", err)
	}
}
