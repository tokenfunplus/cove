package chat

import (
	"context"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/mindmap"
)

const englishMapName = `(?:mind[ -]?map|knowledge graph)`
const englishMapTarget = `(?:(?:a|an|the) +)?(?:(?:simple|detailed|short|compact|visual|interactive|editable|hierarchical|source-linked|sample|example|[[:alnum:]]+(?:-[[:alnum:]]+)*-level) +)*` + englishMapName +
	`(?:[.!?]?$|[,;]| +(?:of|for|from|about|on|based on|using|with|that|and|please|showing|summari[sz]ing|grouping|covering|capturing)\b)`

var englishMapRequest = regexp.MustCompile(`(?i)^(?:(?:please|can you|could you|would you|help me)[ ,]+)*(?:` +
	`(?:make|build|create|draw|generate|show|give|produce) +(?:me +)?` + englishMapTarget +
	`|(?:organize|organise|convert|turn|summari[sz]e|visuali[sz]e)\b.{0,125}?\b(?:into|as) +` + englishMapTarget +
	`|map (?:the |these |this |my )?(?:web |attached )?(?:notes|passage|meeting|discussion|record|text|answer|selection|conversation|article)\b` +
	`|` + englishMapName + `(?:[.!]?$| +(?:of|for) +))`)

const chineseMapName = `(?:\x{601D}\x{7EF4}\x{5BFC}\x{56FE}|\x{77E5}\x{8BC6}\x{56FE}\x{8C31}|\x{5BFC}\x{56FE}|\x{8111}\x{56FE})`
const chineseMapTarget = `\s*(?:(?:\x{4E00}|\x{4E24})?[\x{5F20}\x{4EFD}\x{4E2A}\x{5E45}\x{5957}])?(?:\x{7B80}\x{5355}|\x{8BE6}\x{7EC6}|\x{6E05}\x{6670}|\x{7B80}\x{660E}|\x{5206}\x{5C42}|\x{53EF}\x{4EA4}\x{4E92}|\x{53EF}\x{7F16}\x{8F91}|[\x{4E00}\x{4E8C}\x{4E09}\x{56DB}\x{4E94}\x{516D}\x{4E03}\x{516B}\x{4E5D}\x{5341}0-9]+\x{5C42})*(?:\x{7684})?\s*` + chineseMapName
const chineseMapOutput = chineseMapTarget + `\s*(?:[\x{3002}\x{FF01}!\x{FF1F}?]?$|[\x{FF0C},\x{FF1B};]|(?:\x{5E76}|\x{4FDD}\x{7559}|\x{5305}\x{62EC}|\x{5305}\x{542B}|\x{8986}\x{76D6}|\x{7A81}\x{51FA}|\x{7ED9}\x{6211}))`
const chineseMapVerb = `(?:\x{751F}\x{6210}|\x{5236}\x{4F5C}|\x{753B}\x{51FA}|\x{7ED8}\x{5236}|\x{521B}\x{5EFA}|\x{6784}\x{5EFA}|\x{8F93}\x{51FA}|\x{505A}|\x{753B})`

var chineseMapRequest = regexp.MustCompile(`^(?:(?:\x{8BF7}|\x{5E2E}\x{6211}|\x{80FD}\x{5426}|\x{53EF}\x{4EE5}|\x{9EBB}\x{70E6}|\x{6211}\x{60F3}|\x{6211}\x{9700}\x{8981}|\x{80FD}\x{4E0D}\x{80FD}|\x{7ED9}\x{6211})\s*)*(?:` +
	chineseMapVerb + chineseMapOutput +
	`|(?:\x{628A}|\x{5C06}|\x{7528}|\x{6839}\x{636E}|\x{57FA}\x{4E8E}|\x{6574}\x{7406}|\x{603B}\x{7ED3}|\x{63D0}\x{70BC}|\x{5F52}\x{7EB3}).{0,85}?(?:\x{6210}|\x{4E3A}|` + chineseMapVerb + `)` + chineseMapOutput +
	`|(?:\x{7528}|\x{4EE5})` + chineseMapTarget + `\s*(?:\x{603B}\x{7ED3}|\x{6982}\x{62EC}|\x{6574}\x{7406}|\x{5C55}\x{793A}|\x{5448}\x{73B0}|\x{5F52}\x{7EB3})` +
	`|` + chineseMapName + `[\x{3002}\x{FF01}!]?$)`)

// A how-to or definition is an ordinary question even if it contains the
// same verbs as an explicit request to organize a passage.
var mapQuestion = regexp.MustCompile(`(?i)\b(how to|do not|why|not to|how (do|can) (I|we))\b|\x{5982}\x{4F55}|\x{600E}\x{4E48}\x{505A}|\x{662F}\x{4EC0}\x{4E48}`)

type mapRequest struct{ passage, instruction string }

func requestedMap(body string) (mapRequest, bool) {
	body = strings.TrimSpace(body)
	// Accept an instruction above or below the supplied passage. A map mentioned
	// inside a long quoted document does not select a response format.
	first, rest, _ := strings.Cut(body, "\n")
	lastStart := strings.LastIndexByte(body, '\n') + 1
	for i, line := range []string{first, body[lastStart:]} {
		if i == 1 && lastStart == 0 {
			break
		}
		head, inline := line, ""
		if pivot := strings.IndexAny(line, ":\uff1a"); pivot >= 0 {
			head = line[:pivot]
			_, size := utf8.DecodeRuneInString(line[pivot:])
			inline = line[pivot+size:]
		}
		head = strings.TrimSpace(head)
		if utf8.RuneCountInString(head) > 200 || strings.Contains(head, "\u4e0d\u8981") || strings.Contains(head, "\u4e0d\u7528") || strings.Contains(head, "\u4e0d\u9700\u8981") {
			continue
		}
		if mapQuestion.MatchString(head) || !englishMapRequest.MatchString(head) && !chineseMapRequest.MatchString(head) {
			continue
		}
		if i == 1 {
			return mapRequest{passage: strings.TrimSpace(body[:lastStart]), instruction: head}, true
		}
		return mapRequest{passage: strings.TrimSpace(inline + "\n" + rest), instruction: head}, true
	}
	return mapRequest{}, false
}

func mapAttachmentPassages(sources []documents.Prepared, name string) []string {
	var parts []string
	matches := 0
	for _, source := range sources {
		if name != "" && source.Name != name {
			continue
		}
		matches++
		for _, sec := range source.ForProvider().Sections {
			parts = append(parts, sec.Text)
		}
	}
	if name != "" && matches != 1 {
		return nil
	}
	return parts
}

func (s *Service) mapSource(ctx context.Context, input SendInput, req mapRequest, attachments []documents.Prepared) (*mindmap.Source, string, error) {
	// The two source actions stage a named text attachment. Other documents and
	// source-link metadata already in the draft are outside the selected scope.
	instruction := strings.ToLower(req.instruction)
	special := ""
	switch {
	case strings.Contains(instruction, "web selection") || strings.Contains(instruction, "\u7f51\u9875\u9009\u533a") || strings.Contains(instruction, "\u7f51\u9875\u9009\u6bb5"):
		special = "Web selection.txt"
	case strings.Contains(instruction, "attached answer") || strings.Contains(instruction, "\u9644\u52a0\u7684\u56de\u7b54") || strings.Contains(instruction, "\u9644\u4e0a\u7684\u56de\u7b54"):
		special = "From Cove's answer.txt"
	}
	if special != "" && (len(attachments) > 0 || req.passage == "") {
		return mindmap.Capture(strings.TrimSuffix(special, ".txt"), mapAttachmentPassages(attachments, special)), "", nil
	}
	if len(attachments) > 0 {
		name := "Attached passages"
		if len(attachments) == 1 {
			name = attachments[0].Name
		}
		return mindmap.Capture(name, mapAttachmentPassages(attachments, "")), "", nil
	}
	if req.passage != "" {
		return mindmap.Capture("Pasted passage", []string{modelAppReferences(req.passage)}), "", nil
	}
	// Resolve an explicitly retrospective request only against accepted Chat
	// history. If several sets of notes fit, the ordinary reply can clarify.
	if !regexpHistory.MatchString(instruction) || input.EditOfBatchID != "" {
		return nil, "", nil
	}
	items, err := s.store.LoadBatchContext(ctx, input.ConversationID)
	if err != nil || len(items) == 0 {
		return nil, "", err
	}
	if len(items) > 1 && !regexpLast.MatchString(instruction) {
		return nil, "", nil
	}
	item := items[len(items)-1]
	view, err := s.store.LoadConversation(ctx, input.ConversationID)
	if err != nil {
		return nil, "", err
	}
	if regexpAssistant.MatchString(instruction) {
		selected, err := s.store.GetGeneration(ctx, item.SelectedGenerationID)
		if err != nil {
			return nil, "", err
		}
		for _, msg := range view.Messages {
			if msg.ID != selected.AssistantMessageID {
				continue
			}
			body := msg.Body
			if msg.MindMapProse != nil {
				body = *msg.MindMapProse
			}
			return mindmap.Capture("From Cove's answer", []string{body}), item.SelectedGenerationID, nil
		}
		return nil, "", nil
	}
	for _, msg := range view.Messages {
		if msg.ID == item.UserMessageID {
			for _, b := range view.GenerationBatches {
				if b.UserMessageID != msg.ID || len(b.Attachments) == 0 {
					continue
				}
				var parts []string
				for _, a := range b.Attachments {
					for _, sec := range a.ForProvider().Sections {
						parts = append(parts, sec.Text)
					}
				}
				return mindmap.Capture("Earlier attachments", parts), item.SelectedGenerationID, nil
			}
			return mindmap.Capture("Earlier message", []string{modelAppReferences(msg.Body)}), item.SelectedGenerationID, nil
		}
	}
	return nil, "", nil
}

var regexpHistory = regexp.MustCompile(`(?i)\b(above|earlier|previous|last|your answer)\b|\x{521A}\x{624D}|\x{4E0A}\x{9762}|\x{524D}\x{9762}|\x{4E4B}\x{524D}|\x{4E0A}\x{4E00}|\x{4E0A}\x{4E2A}|\x{521A}\x{521A}`)
var regexpLast = regexp.MustCompile(`(?i)\b(last|previous)\b|\x{521A}\x{624D}|\x{4E0A}\x{4E00}|\x{4E0A}\x{4E2A}|\x{521A}\x{521A}`)
var regexpAssistant = regexp.MustCompile(`(?i)\b(answer|response|explanation|reply)\b|\x{56DE}\x{590D}|\x{56DE}\x{7B54}|\x{89E3}\x{91CA}`)

// Map requests take precedence over generic interactive cards. An empty source
// explicitly records that the reader still needs to choose a passage.
func (s *Service) prepareMindMap(ctx context.Context, input SendInput, req mapRequest, attachments []documents.Prepared) (*mindmap.Source, string, error) {
	src, history, err := s.mapSource(ctx, input, req, attachments)
	if err == nil && src == nil {
		src = &mindmap.Source{}
	}
	return src, history, err
}
