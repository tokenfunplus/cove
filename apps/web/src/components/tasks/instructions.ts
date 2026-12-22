import type { TaskStep } from "@cove/api-contract";

export const instructions: Partial<Record<TaskStep, string>> = {
  translate:
    "Translate into Simplified Chinese. Preserve names and numbers. Keep 24-hour times without adding a time of day.",
  summarize:
    "Summarize the source in its original language. Keep key facts, dates, decisions and next steps.",
  todos:
    "Extract actionable follow-ups, one per line with owner and dates where stated. Keep the source language. Do not invent tasks.",
  flashcard:
    "Create one Japanese study card from the source. First line: a question. Remaining lines: the answer with a brief explanation.",
};

// Compare exact values, including repeated amounts. Never silently rewrite model output.
export function changedNumbers(source: string, result: string) {
  const values = (text: string) => (text.match(/[-+]?\d+(?:[.,:]\d+)*/g) ?? []).sort().join(" ");
  return values(source) !== values(result);
}
