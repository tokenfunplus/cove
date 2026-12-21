package api

import (
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestPersonalSkillsRequireScopeRevisionAndReviewedSteps(t *testing.T) {
	b := newSuggestionBrowser(t)
	ctx := t.Context()
	project, err := b.store.SaveProject(ctx, "", persistence.ProjectInput{Name: "Review"})
	if err != nil {
		t.Fatal(err)
	}
	c, err := b.store.CreateProjectConversation(ctx, "", project.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	input := map[string]any{"conversation_id": c.ID, "project_id": project.ID}
	skill := persistence.PersonalSkill{Name: " Reading ", Trigger: "Review"}
	for _, steps := range [][]string{nil, {"execute"}, {"custom"}, {"memory", "draft"}, {"todos", "ocr"}, {"reading", "reading"}, {"draft", "custom"}, {"summarize", "summarize", "summarize", "summarize", "summarize", "summarize", "summarize", "summarize", "draft"}} {
		skill.Steps = steps
		input["skill"] = skill
		b.post("save-skill", input, 400, nil)
	}
	skill.Steps = []string{"translate", "summarize", "reading"}
	input["skill"] = skill
	b.post("save-skill", input, 200, &skill)
	if skill.Name != "Reading" || skill.ID == "" || skill.Revision != 1 {
		t.Fatal("invalid saved skill")
	}
	var rows []persistence.PersonalSkill
	b.post("skills", "{}", 200, &rows)
	if len(rows) != 0 {
		t.Fatal("project skill leaked outside project")
	}
	b.post("save-skill", map[string]any{"skill": skill}, 409, nil)
	skill.Name = "Notes"
	input["skill"] = skill
	b.post("save-skill", input, 200, nil)
	b.post("save-skill", input, 409, nil)
	delete(input, "skill")
	input["id"], input["revision"] = skill.ID, 1
	b.post("delete-skill", input, 409, nil)
	b.post("skills", input, 200, &rows)
	if len(rows) != 1 || rows[0].Name != "Notes" || rows[0].Revision != 2 {
		t.Fatal("invalid update")
	}
	input["revision"] = 2
	b.post("delete-skill", input, 204, nil)
	b.post("skills", input, 200, &rows)
	if len(rows) != 0 {
		t.Fatal("skill survived removal")
	}
	if err := b.store.MoveConversation(ctx, c.ID, "", c.MembershipRevision); err != nil {
		t.Fatal(err)
	}
	b.post("skills", input, 409, nil)
	skill.ID, skill.Revision = "", 0
	b.post("save-skill", map[string]any{"skill": skill}, 200, nil)
	if err := b.store.ClearChatData(ctx); err != nil {
		t.Fatal(err)
	}
	b.post("skills", "{}", 200, &rows)
	if len(rows) != 1 || rows[0].Name != skill.Name {
		t.Fatal("clearing chats removed an independent personal skill")
	}
}

func TestRecallScopeEvidenceAndLocalModelOnly(t *testing.T) {
	b := newSuggestionBrowser(t)
	ctx := t.Context()
	p, err := b.store.SaveProject(ctx, "", persistence.ProjectInput{Name: "Review"})
	if err != nil {
		t.Fatal(err)
	}
	create := func(title, project string) persistence.Conversation {
		c, err := b.store.CreateProjectConversation(ctx, title, project, "")
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	current := create("Orchid now", p.ID)
	other := create("Orchid elsewhere", "")
	archived := create("Orchid archive", p.ID)
	if err := b.store.SetConversationArchived(ctx, archived.ID, true); err != nil {
		t.Fatal(err)
	}
	hit := create("Research", p.ID)
	msg, err := b.store.AddMessage(ctx, hit.ID, persistence.MessageInput{Role: "user", Body: "Consider Orchid budget."})
	if err != nil {
		t.Fatal(err)
	}
	b.post("save", map[string]any{"conversation_id": hit.ID, "project_id": p.ID, "memory": persistence.Memory{Scope: "conversation", Text: "Orchid private"}}, 200, nil)
	b.post("save", map[string]any{"conversation_id": current.ID, "project_id": p.ID, "memory": persistence.Memory{Scope: "project", Text: "Orchid review"}}, 200, nil)
	var result chat.RecallResult
	input := map[string]any{"conversation_id": current.ID, "project_id": p.ID, "terms": []string{"Orchid", "budget", "orchid"}}
	b.post("recall", input, 200, &result)
	if len(result.Memories) != 1 || result.Memories[0].Text != "Orchid review" || len(result.Chats) != 1 || result.Chats[0].ID != hit.ID || result.Chats[0].MessageID != msg.ID || result.Chats[0].Excerpt == "" {
		t.Fatal("unexpected recall scope or missing evidence")
	}
	b.post("recall", map[string]any{"terms": []string{"Orchid"}}, 200, &result)
	if len(result.Memories) != 0 || len(result.Chats) != 1 || result.Chats[0].ID != other.ID {
		t.Fatal("unexpected ungrouped scope")
	}
	input["project_id"] = ""
	b.post("recall", input, 409, nil)
	for _, terms := range [][]string{nil, {" "}, {"a", "b", "c", "d", "e", "f", "g"}} {
		b.post("recall", map[string]any{"terms": terms}, 400, nil)
	}
	b.post("transform", map[string]any{"model_id": "external", "instruction": "Summarize", "source": "local text"}, 400, nil)
}
