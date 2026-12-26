import {
  cardBlock,
  type AttachmentSnapshot,
  type GenerationBatch,
  type Message,
} from "@cove/api-contract";
import type { BrowserApp } from "@/api/browser-apps";

export interface SuggestedText {
  placement?: "chat";
  origin: "passage" | "answer";
  text: string;
}

export interface AppSuggestionInput {
  submitted?: { conversationId: string; projectId?: string; submittedAt: string };
  instruction: string;
  source?: SuggestedText;
  passage?: { batchId: string; documentId: string; origin: "passage" };
}

// Identify which end of a pasted passage contains the user's instruction.
// Capability selection itself uses the on-device sentence model.
const instructionLine =
  /[?\uff1f][\s"']*$|^(?:please\b|open\b|launch\b|i (?:need|want|could use)\b|turn\b|create\b|draw\b|can\b|could\b|what\b|when\b|how\b|who\b|which\b|explain\b|help\b|compare\b|organize\b|group\b|summarize\b|make\b|build\b|\u8bf7|\u5e2e\u6211|\u68b3\u7406|\u5206\u6790|\u6bd4\u8f83|\u628a|\u5c07|\u5c06|\u80fd\u5e2e|\u80fd\u5426|\u53ef\u4ee5|\u6211\u60f3|\u6253\u5f00|\u6253\u958b|\u8acb|\u5e6b\u6211)/iu;

// A named launch uses the installed copy's display name and opens only its panel.
export function requestedAppName(instruction: string) {
  return /^(?:(?:please\s+)?(?:open|launch|bring\s+up)\s+|(?:\u8bf7|\u8acb)?(?:\u6253\u5f00|\u6253\u958b|\u542f\u52a8|\u555f\u52d5)\s*)(.+?)[.!?\u3002\uff01\uff1f]?$/iu
    .exec(instruction.trim())?.[1]?.trim().toLowerCase();
}

export function appSuggestionInput(
  userBody: string,
  answer: string,
  attachments: AttachmentSnapshot[],
  batchId?: string,
  interactive = false,
): AppSuggestionInput | undefined {
  if (attachments.some((doc) => doc.app_context)) return;
  const body = userBody.trim();
  const boundary = body.indexOf("\n");
  let instruction = body;
  let pasted: string | undefined;
  if (boundary >= 0) {
    const lastBreak = body.lastIndexOf("\n");
    const head = body.slice(0, boundary).trim();
    const tail = body.slice(lastBreak + 1).trim();
    const leading = head.length <= 640 && instructionLine.test(head);
    const trailing = tail.length <= 640 && instructionLine.test(tail);
    if (leading === trailing) return;
    instruction = leading ? head : tail;
    pasted = (
      leading ? body.slice(boundary + 1) : body.slice(0, lastBreak)
    ).trim();
  }
  if (
    !instruction ||
    instruction.includes("cove://open/") ||
    instruction.length > 640 ||
    Array.from(instruction).length > 320
  )
    return;
  const input: AppSuggestionInput = { instruction };
  // A generated UI block is never a shareable answer or a reason to
  // suppress a suggestion based solely on an intact user instruction.
  if (interactive && cardBlock(answer))
    return !attachments.length && pasted === undefined ? input : undefined;
  let passage = answer;
  let origin: SuggestedText["origin"] = "answer";
  if (attachments.length) {
    const [doc] = attachments;
    if (
      boundary >= 0 ||
      attachments.length !== 1 ||
      !doc ||
      doc.retrieval ||
      doc.media_type !== "text/plain" ||
      doc.characters > 12000
    )
      return input;
    if (doc.deferred && batchId) {
      input.passage = { batchId, documentId: doc.id, origin: "passage" };
      return input;
    }
    passage = doc.sections.map((section) => section.text).join("\n");
    origin = "passage";
  } else if (pasted !== undefined) {
    passage = pasted;
    origin = "passage";
  }
  if (passage.trim() && passage.length <= 24000 && Array.from(passage).length <= 12000) {
    input.source = { text: passage, origin };
  }
  return input;
}

export function completedPrompt(
  batch: GenerationBatch,
  answer: Message,
) {
  if (
    batch.targets.length !== 1 ||
    batch.state !== "completed" ||
    batch.context_skipped ||
    batch.web_search ||
    answer.role !== "assistant"
  )
    return;
  const generation = batch.targets[0]!.generation;
  if (
    generation.state !== "completed" ||
    generation.assistant_message_id !== answer.id ||
    generation.verification?.status === "failed" ||
    generation.configuration_snapshot.mini_app
  )
    return;
  return batch.submitted_prompt?.trim() || undefined;
}

export function suggestedPanels(apps: BrowserApp[]) {
  const groups = new Map<string, { examples: string[]; apps: BrowserApp[] }>();
  for (const app of apps) {
    const views = app.manifest.views;
    if (!app.enabled || !views?.panel) continue;
    const description = app.manifest.description?.trim() || app.manifest.name;
    const examples = views.suggestFor ?? [
      description,
      ...(app.manifest.actions ?? []).slice(0, 3).map(action => action.description),
    ].map(text => Array.from(text.replaceAll("\0", " ").trim()).slice(0, 160).join("")).filter(Boolean);
    if (!examples.length) continue;
    const key = JSON.stringify(examples);
    const group = groups.get(key);
    if (group) group.apps.push(app);
    else groups.set(key, { examples, apps: [app] });
  }
  return Array.from(groups.values());
}

// A plain-text side panel alone never opts an existing app into live Chat.
export function chatPanelMode(app: BrowserApp) {
  const views = app.manifest.views;
  if (!app.enabled || !views?.panel || !views.accepts?.includes("text/plain")) return;
  if (views.chat === "view") return "view";
  if (app.grants?.includes("chat.attach")) {
    const edit = app.manifest.actions?.find(action => action.name === "chat.edit");
    const fields = edit?.inputSchema.properties;
    if (fields?.text?.type === "string" && !fields.text.enum && Object.keys(fields).length === 1)
      return "edit";
    if (views.chat === "summary") return "summary";
  }
  if (views.chat === "summary") return "view";
}
