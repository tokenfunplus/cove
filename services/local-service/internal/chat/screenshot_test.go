package chat

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	"image/png"
	"slices"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

func grayPNG(t *testing.T, shade byte) documents.Input {
	t.Helper()
	img := image.NewGray(image.Rect(0, 0, 2, 1))
	img.Pix[0] = shade
	var data bytes.Buffer
	if err := png.Encode(&data, img); err != nil {
		t.Fatal(err)
	}
	return documents.Input{Name: "Screenshot.png", Data: data.Bytes()}
}

func TestScreenshotOriginalDeliveredInInitialFollowupRetryAndIndependentBranch(t *testing.T) {
	ctx := t.Context()
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	c, err := store.CreateConversation(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	source := &classifiedProviderSource{profileProviderSource: fakeProviderProfiles("configured")}
	model := "vision"
	upstream := &modelStreamsProvider{streams: map[string][]provider.CompletionStream{}}
	for range 5 {
		upstream.streams[model] = append(upstream.streams[model], &fakeStream{events: []provider.Event{{Type: provider.EventDelta, Delta: "Answer"}, {Type: provider.EventCompleted}}})
	}
	service := NewService(store, source, upstream)
	screenshot := grayPNG(t, 37)
	encoded := base64.StdEncoding.EncodeToString(screenshot.Data)
	input := SendInput{ConversationID: c.ID, ClientRequestID: "image", ProviderID: "configured", ModelID: model, Attachments: []documents.Input{screenshot}}
	preview, err := service.PreviewGenerationContext(ctx, input)
	if err != nil || len(preview) != 1 || len(preview[0].PNGImages) != 0 || !strings.Contains(preview[0].Content, "2 x 1") {
		t.Fatal("invalid screenshot preview", err)
	}
	first, err := service.StartGenerationBatch(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	waitFileBatch(t, service, first.Batch.ID)
	view, err := service.ReadConversation(ctx, c.ID)
	if err != nil || view.Title != "Screenshot.png" || view.Messages[0].Body != "" {
		t.Fatal("image-only turn did not preserve empty user text and derive a title", err)
	}
	if results, err := store.SearchConversations(ctx, "an", false); err != nil || len(results) != 1 {
		t.Fatal("short literal search failed across an image-only turn", err)
	}
	for _, public := range []any{view, first, preview} {
		raw, e := json.Marshal(public)
		if e != nil || bytes.Contains(raw, []byte(encoded)) {
			t.Fatal("original exposed in read model", e)
		}
	}
	input.ClientRequestID, input.Attachments, input.Body = "follow", nil, "Explain the highlighted area."
	source.metadata.Capabilities = []string{"text_input"}
	if _, err := service.StartGenerationBatch(ctx, input); !errors.Is(err, documents.ErrInvalidDocument) {
		t.Fatal("text-only follow-up accepted image history", err)
	}
	if _, err := service.RetryGenerationTarget(ctx, first.Batch.Targets[0].ID, "unavailable-retry"); !errors.Is(err, documents.ErrInvalidDocument) {
		t.Fatal("text-only retry accepted image", err)
	}
	source.metadata.Capabilities = []string{"image_input"}
	follow, err := service.StartGenerationBatch(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	waitFileBatch(t, service, follow.Batch.ID)
	if _, err = service.RetryGenerationTarget(ctx, first.Batch.Targets[0].ID, "retry-image"); err != nil {
		t.Fatal(err)
	}
	waitFileBatch(t, service, first.Batch.ID)
	input.ClientRequestID, input.EditOfBatchID = "branch", follow.Batch.ID
	branch, err := service.StartGenerationBatch(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	waitFileBatch(t, service, branch.Batch.ID)
	if err := service.DeleteConversation(ctx, c.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = service.RetryGenerationTarget(ctx, branch.Batch.Targets[0].ID, "branch-retry"); err != nil {
		t.Fatal(err)
	}
	waitFileBatch(t, service, branch.Batch.ID)
	calls := upstream.messagesFor(model)
	if len(calls) != 5 {
		t.Fatal("unexpected inference call count", len(calls))
	}
	for _, messages := range calls {
		if messages[0].Role != "user" || !slices.Equal(messages[0].PNGImages, []string{encoded}) {
			t.Fatal("model did not receive the frozen original on the correct user message")
		}
		for _, message := range messages[1:] {
			if len(message.PNGImages) != 0 {
				t.Fatal("image repeated on another message")
			}
		}
	}
}

func TestScreenshotQuotaRejectsTurnAtomically(t *testing.T) {
	ctx := t.Context()
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	c, err := store.CreateConversation(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	profiles := fakeProviderProfiles("compatible", "other")
	p := profiles.profiles["other"]
	p.Kind = provider.KindNearAIPreset
	profiles.profiles["other"] = p
	service := NewService(store, profiles, &fakeProvider{stream: &fakeStream{events: []provider.Event{{Type: provider.EventDelta, Delta: "Answer"}, {Type: provider.EventCompleted}}}})
	input := SendInput{ConversationID: c.ID, ClientRequestID: "four", ProviderID: "other", ModelID: "model", Body: "Compare"}
	for i := range 4 {
		input.Attachments = append(input.Attachments, grayPNG(t, byte(i)))
	}
	if _, err = service.StartGenerationBatch(ctx, input); !errors.Is(err, documents.ErrInvalidDocument) {
		t.Fatal("NearAI admitted image", err)
	}
	p.Kind = provider.KindLocal
	profiles.profiles["other"] = p
	if _, err = service.StartGenerationBatch(ctx, input); !errors.Is(err, documents.ErrInvalidDocument) {
		t.Fatal("managed text-only model admitted image", err)
	}
	input.ProviderID = "compatible"
	first, err := service.StartGenerationBatch(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	waitFileBatch(t, service, first.Batch.ID)
	input.ClientRequestID, input.Attachments = "fifth", []documents.Input{grayPNG(t, 4)}
	if _, err = service.StartGenerationBatch(ctx, input); !errors.Is(err, documents.ErrInvalidDocument) {
		t.Fatal("fifth image was accepted", err)
	}
	view, err := service.ReadConversation(ctx, c.ID)
	if err != nil || len(view.GenerationBatches) != 1 || len(view.Messages) != 2 {
		t.Fatal("rejection changed history", err)
	}
}
