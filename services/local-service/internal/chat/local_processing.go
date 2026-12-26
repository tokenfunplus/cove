package chat

import (
	"context"
	"errors"
	"path"
	"strings"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

func (service *Service) ProcessLocalFile(ctx context.Context, modelID string, input documents.Input, language string) (localmodels.Processed, error) {
	if service.localModels == nil {
		return localmodels.Processed{}, errors.New("Local file processing is unavailable.")
	}
	return service.localModels.Process(ctx, modelID, input, language)
}

func (service *Service) scanPDF(ctx context.Context, input documents.Input) (documents.Prepared, error) {
	input.Name = strings.TrimSpace(input.Name)
	if !strings.EqualFold(path.Ext(input.Name), ".pdf") {
		return service.parseAttachment(ctx, input)
	}
	output, err := service.ProcessLocalFile(ctx, localmodels.OCRModelID, input, "")
	if err != nil {
		return documents.Prepared{}, err
	}
	return documents.FromOCR(ctx, input, output.Pages)
}

func (service *Service) RunLocalTool(ctx context.Context, method string, input localmodels.ToolInput) (localmodels.ToolResult, error) {
	if service.localModels == nil {
		return localmodels.ToolResult{}, errors.New("Local tools are unavailable.")
	}
	return service.localModels.RunTool(ctx, method, input)
}

func (service *Service) WordTimingLocales(ctx context.Context) []string {
	if service.localModels == nil {
		return nil
	}
	return service.localModels.WordTimingLocales(ctx)
}
