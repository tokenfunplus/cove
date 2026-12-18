import type { CardRun, CardSubmission } from "@cove/api-contract";
import { LocalServiceError, request } from "./client";
export const loadInteractiveCard = (id: string) =>
  request<CardRun>(
    `/api/generations/${encodeURIComponent(id)}/interactive-card`,
    { method: "POST" },
  );
export async function loadVisualReply(id: string, signal: AbortSignal) {
  const result = await request<import("@cove/api-contract").VisualResult>(
    `/api/generations/${encodeURIComponent(id)}/interactive-card`,
    { method: "POST", signal },
  ).catch((error: unknown) => {
    // A retry cannot change the contents of a completed answer.
    if (error instanceof LocalServiceError && error.envelope.error.code === "invalid_interactive_card")
      return null;
    throw error;
  });
  if (!result) return null;
  if (result.generation_id !== id || result.visual?.cove_ui !== 2)
    throw new Error("This visual reply is unavailable.");
  return result.visual;
}
export const saveInteractiveCard = (input: CardSubmission) =>
  request<CardRun>(
    `/api/generations/${encodeURIComponent(input.generation_id)}/interactive-card`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
