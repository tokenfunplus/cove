import { request } from "./client";

export type ChromePairing = { code: string; expires_in: number };

export function createChromePairing() {
  return request<ChromePairing>("/api/chrome-extension", { method: "POST" });
}

export function revokeChromeAccess() {
  return request<void>("/api/chrome-extension", { method: "DELETE" });
}

export async function claimExtensionTask(conversationId: string) {
  const task = await request<{ conversation_id: string; text: string }>(
    "/api/chrome-extension/task", { method: "POST" },
  );
  if (task.conversation_id !== conversationId || !task.text?.trim()) {
    throw new Error("This task is unavailable in the selected chat.");
  }
  return { conversationId, text: task.text };
}
