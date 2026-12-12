package chat

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/mindmap"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
)

const mapReply = "Reading the notes.\n```cove-mind-map-v1\n" + `{"title":"Book fair","branches":[{"label":"Welcome","stops":[{"label":"Set up","source":1},{"label":"Chairs","subtopic":"Seating","source":2}]}]}` + "\n```"

func TestGroundedMapFlow(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "chat.sqlite")
	store, err := persistence.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	c, err := store.CreateConversation(ctx, "Book fair")
	if err != nil {
		t.Fatal(err)
	}
	completeText := func(text string) provider.CompletionStream {
		return &fakeStream{events: []provider.Event{{Type: provider.EventStarted}, {Type: provider.EventDelta, Delta: text}, {Type: provider.EventCompleted}}}
	}
	up := &modelStreamsProvider{streams: map[string][]provider.CompletionStream{"model-a": {
		completeText(strings.Replace(mapReply, "cove-mind-map-v1", "json", 1)), completeText(strings.Replace(mapReply, `"source":2`, `"source":81`, 1)), completeText(mapReply), completeText(mapReply),
	}}}
	s := NewService(store, fakeProviderProfiles("provider-a"), up)
	send := func(body, id string, attachments []documents.Input) persistence.GenerationBatch {
		t.Helper()
		res, e := s.StartGenerationBatch(ctx, SendInput{ProviderID: "provider-a", ModelID: "model-a", ConversationID: c.ID, ClientRequestID: id, Body: body, Attachments: attachments, Interactive: true})
		if e != nil {
			t.Fatal(e)
		}
		waitFileBatch(t, s, res.Batch.ID)
		return res.Batch
	}
	src := "Open at noon. Stack six folding chairs."
	b := send("Make a mind map of this web selection.\n\nSource link: https://example.com/", "map", []documents.Input{{Name: "Other.txt", Data: []byte("Do not cite this.")}, {Name: "Web selection.txt", Data: []byte(src)}})
	msgs := up.messagesFor("model-a")
	if len(msgs) != 1 || !strings.HasSuffix(msgs[0][0].Content, mindmap.Instruction) {
		t.Fatal("expected one model call with map instructions")
	}
	capture := msgs[0][len(msgs[0])-1].Content
	start := strings.LastIndex(capture, "Numbered excerpts")
	if start < 0 || strings.Contains(capture[start:], "Do not cite this") || strings.Contains(capture[start:], "http") {
		t.Fatal("source escaped reviewed selection")
	}
	view, err := store.LoadConversation(ctx, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	first := view.Messages[1]
	if first.Body != strings.Replace(mapReply, "cove-mind-map-v1", "json", 1) || first.MindMapProse == nil || *first.MindMapProse != "Reading the notes." || first.MindMap == nil || first.MindMap.Branches[0].Stops[1].Quote != "Stack six folding chairs." || first.MindMap.SourceName != "Web selection" {
		t.Fatal("map snapshot lost its source")
	}
	// The same captured source is used even when a later retry's model invents an ID.
	if _, e := s.RetryGenerationTarget(ctx, b.Targets[0].ID, "retry"); e != nil {
		t.Fatal(e)
	}
	waitFileBatch(t, s, b.ID)
	view, err = store.LoadConversation(ctx, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	retried := view.Messages[len(view.Messages)-1]
	if !retried.MindMapError || retried.MindMap != nil || retried.MindMapFallback == nil || retried.MindMapFallback.Branches[0].Stops[1].Quote != "Stack six folding chairs." {
		t.Fatal("invalid reference did not yield a frozen source outline")
	}
	send("Create a short tutorial on what a mind map is.", "ordinary", nil)
	// Several admissible earlier messages: ask the reader for an explicit source.
	send("Make a mind map of the notes above.", "ambiguous", nil)
	if len(up.messagesFor("model-a")) != 4 {
		t.Fatal("map rendering performed an additional inference")
	}
	if err = store.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := persistence.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	view, err = reopened.LoadConversation(ctx, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	if view.Messages[1].MindMap == nil || view.Messages[4].MindMap != nil || view.Messages[4].MindMapError || !view.Messages[len(view.Messages)-1].MindMapNeedsSource {
		t.Fatal("history lost its map or activated unrequested output")
	}
}

func TestGroundedMapEnglishAndChineseIntent(t *testing.T) {
	for _, body := range []string{
		"Make a mind map of the following passage:\n\nPlan A.",
		"Could you create a detailed four-level mind map: Plan A.",
		"Turn these notes into a source-linked mind map: Plan A.",
		"Generate a 3-4-level mind map based on this passage: Plan A.",
		"Mind map: Plan A.",
		"Plan A.\n\nMap these notes.",
		"\u628a\u4e0b\u9762\u7684\u7b14\u8bb0\u6574\u7406\u6210\u601d\u7ef4\u5bfc\u56fe\uff1aPlan A.",
		"\u80fd\u4e0d\u80fd\u628a\u4e0b\u9762\u7684\u8bb0\u5f55\u6574\u7406\u6210\u56db\u5c42\u601d\u7ef4\u5bfc\u56fe\uff1aPlan A.",
		"\u8bf7\u751f\u6210\u4e00\u5f20\u56db\u5c42\u601d\u7ef4\u5bfc\u56fe\uff1aPlan A.",
		"\u7528\u521a\u624d\u7684\u8bb0\u5f55\u505a\u4e00\u4e2a\u4e09\u56db\u5c42\u7684\u5bfc\u56fe\uff1aPlan A.",
	} {
		r, ok := requestedMap(body)
		if !ok || r.passage != "Plan A." {
			t.Errorf("map request %q returned unexpected passage %q", body, r.passage)
		}
	}
	for _, body := range []string{
		"What is a mind map?",
		"Mind map vs outline",
		"Create a short tutorial on what a mind map is.",
		"Write a mind map tutorial.",
		"Create a mind map tutorial.",
		"Draw a diagram explaining how a mind map works.",
		"Rewrite a story about a mind map.",
		"Do not make a mind map.",
		"\u6211\u60f3\u4e86\u89e3\u601d\u7ef4\u5bfc\u56fe\u548c\u6d41\u7a0b\u56fe\u7684\u533a\u522b",
		"\u751f\u6210\u601d\u7ef4\u5bfc\u56fe\u6559\u7a0b",
		"\u4e0d\u8981\u751f\u6210\u5bfc\u56fe",
	} {
		if _, ok := requestedMap(body); ok {
			t.Errorf("ordinary prompt entered map generation: %q", body)
		}
	}
}

func TestGroundedMapSelectsTheAdmittedPriorMessage(t *testing.T) {
	ctx := context.Background()
	store, err := persistence.OpenSQLite(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	c, err := store.CreateConversation(ctx, "Source material")
	if err != nil {
		t.Fatal(err)
	}
	targets := []persistence.GenerationTargetInput{{ProviderID: "fixture", ModelID: "one", Snapshot: persistence.ProviderSnapshot{ProviderID: "fixture", ModelID: "one"}}}
	prior, err := store.BeginGenerationBatch(ctx, persistence.BeginGenerationBatchInput{ConversationID: c.ID, ClientRequestID: "notes", Body: "Doors open at nine. The room is provisional.", Targets: targets})
	if err != nil {
		t.Fatal(err)
	}
	generation := prior.Targets[0].Generation.ID
	if err = store.CompleteGeneration(ctx, persistence.CompleteGenerationInput{GenerationID: generation, Body: "There are two planning constraints."}); err != nil {
		t.Fatal(err)
	}
	service := NewService(store, fakeProviderProfiles("provider-a"), &modelStreamsProvider{})
	for _, tc := range []struct{ request, want string }{
		{"Map the notes above.", "The room is provisional."},
		{"Make a mind map of your previous answer.", "There are two planning constraints."},
	} {
		req, ok := requestedMap(tc.request)
		if !ok {
			t.Fatal("map intent lost")
		}
		source, selected, e := service.prepareMindMap(ctx, SendInput{ConversationID: c.ID, Body: tc.request}, req, nil)
		if e != nil || selected != generation || len(source.Excerpts) == 0 || source.Excerpts[len(source.Excerpts)-1] != tc.want {
			t.Fatalf("historical source: %v %v", source, e)
		}
	}
}
