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
  const attachment = {media_type:"text/plain", characters:text.length, sections:[{text}]} as AttachmentSnapshot;
  expect(appSuggestionInput(q, "Answer.", [attachment])?.source?.text).toBe(text);
  expect(appSuggestionInput(q, "Answer.", [attachment, attachment])?.source).toBeUndefined();
  expect(appSuggestionInput(q, "Answer.", [{...attachment,retrieval:{}} as AttachmentSnapshot])?.source).toBeUndefined();
  expect(appSuggestionInput(q, "A".repeat(12001), [])?.source).toBeUndefined();
  expect(appSuggestionInput(q, "Answer.", [])?.source).toEqual({origin:"answer",text:"Answer."});
});
