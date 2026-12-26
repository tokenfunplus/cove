import { expect, test } from "vitest";
import type { AttachmentSnapshot } from "@cove/api-contract";
import type { BrowserApp } from "@/api/browser-apps";
import { appSuggestionInput, suggestedPanels } from "./app-suggestions";

test("an older panel can match through ordinary manifest metadata", () => {
  const app = { enabled: true, manifest: {name: "Notebook", description: "Organize meeting notes.", views: {panel:"notes.html"}} } as BrowserApp;
  expect(suggestedPanels([app])).toEqual([{examples:["Organize meeting notes."], apps:[app]}]);
});
test("hand off a single bounded source, leaving ambiguous and oversized input out", () => {
  const q = "Make a grocery list.";
  const text = "One cup of rice.\nTwo red peppers.";
  for (const body of [q + "\n\n" + text, text + "\n\n" + q]) {
    expect(appSuggestionInput(body, "Answer.", [])).toEqual({instruction:q, source:{text,origin:"passage"}});
  }
  const attachment = {id: "a".repeat(64), media_type:"text/plain", characters:text.length, sections:[{text}]} as AttachmentSnapshot;
  expect(appSuggestionInput(q, "Answer.", [attachment])?.source?.text).toBe(text);
  expect(appSuggestionInput(q, "Answer.", [{...attachment, deferred: true, sections: []}], "batch"))
    .toEqual({ instruction: q, passage: { batchId: "batch", documentId: attachment.id, origin: "passage" } });
  expect(appSuggestionInput(q, "Answer.", [attachment, attachment])).toEqual({instruction:q});
  expect(appSuggestionInput(q, "Answer.", [{...attachment,retrieval:{}} as AttachmentSnapshot])).toEqual({instruction:q});
  expect(appSuggestionInput(q, "A".repeat(12001), [])).toEqual({instruction:q});
  expect(appSuggestionInput(q, "Answer.", [])?.source).toEqual({origin:"answer",text:"Answer."});
});

test("a generated card leaves only the original standalone request eligible", () => {
  const request = "Plan 3 reading sessions.";
  const card = 'Prose\n```cove-ui\n{"title":"Private card content"}\n```';
  for (const answer of [card, card.slice(0, -3)]) {
    expect(appSuggestionInput(request, answer, [], "batch", true)).toEqual({ instruction: request });
    expect(appSuggestionInput(request, answer, [{} as AttachmentSnapshot], "batch", true)).toBeUndefined();
    expect(appSuggestionInput("Make a timeline.\nSome notes", answer, [], "batch", true)).toBeUndefined();
  }
});
