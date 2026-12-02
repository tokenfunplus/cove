package chat

import (
	"context"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
)

func TestRecognizeLocalImageValidatesTargetQuestionAndPNG(t *testing.T) {
	manager := localmodels.New(t.TempDir(), "")
	defer manager.Close()
	service := &Service{localModels: manager}
	for _, test := range []struct{ model, prompt, want string }{
		{localmodels.ChatID, "Describe the image", "recognition model"},
		{localmodels.SDTurboID, "Describe the image", "recognition model"},
		{localmodels.InternVLID, strings.Repeat("X", 1001), "1,000"},
		{localmodels.InternVLID, "Describe the image", "valid PNG"},
	} {
		result, err := service.RecognizeLocalImage(context.Background(), test.model, test.prompt, []byte("invalid"))
		if err == nil || !strings.Contains(err.Error(), test.want) || result != "" {
			t.Errorf("model %s: expected %q, got %q, %v", test.model, test.want, result, err)
		}
	}
}
