package persistence

import (
	"context"
	"testing"
	"time"
)

func TestStudioIndexAndUsageExcludeCopiedAnswers(t *testing.T) {
	ctx := context.Background()
	s := projectTestStore(t)
	c, err := s.CreateConversation(ctx, "Source")
	if err != nil {
		t.Fatal(err)
	}
	target := GenerationTargetInput{ProviderID: "fixture", ModelID: "one", Snapshot: ProviderSnapshot{ProviderID: "fixture", ModelID: "one", ProviderName: "Fixture"}}
	run := func(request, edit string) GenerationBatch {
		b, e := s.BeginGenerationBatch(ctx, BeginGenerationBatchInput{ConversationID: c.ID, Body: "Question", ClientRequestID: request, Targets: []GenerationTargetInput{target}, EditOfBatchID: edit})
		if e != nil {
			t.Fatal(e)
		}
		if e := s.CompleteGeneration(ctx, CompleteGenerationInput{GenerationID: b.Targets[0].Generation.ID, Body: "Result"}); e != nil {
			t.Fatal(e)
		}
		return b
	}
	run("first", "")
	b := run("second", "")
	branch := run("third", b.ID)
	links, err := s.BranchLinks(ctx)
	if err != nil || len(links) != 1 || links[0].ID != branch.ConversationID || links[0].Parent != c.ID || links[0].Batch != b.ID {
		t.Fatal("incorrect branch links", err)
	}
	report, err := s.UsageReport(ctx, time.Now())
	if err != nil || len(report.Models) != 1 || report.Models[0].Replies != 3 || report.Models[0].Metered != 0 || report.Days[83] != 3 {
		t.Fatal("unexpected usage totals", err, report.Models)
	}
	report, err = s.UsageReport(ctx, time.Now().AddDate(0, 0, 84))
	if err != nil || len(report.Models) != 0 {
		t.Fatal("failed to age out old usage", err)
	}
}
