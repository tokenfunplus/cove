import { request } from "@/api/client";
import type { AttachmentInput, AttachmentSnapshot } from "@cove/api-contract";

export interface BrowserSelection {
  version: 1;
  id: string;
  intent: "mind-map";
  text: string;
  domain: string;
  url?: string;
}

export interface CaptureReceipt {
  id: string;
  status: "pending" | "accepted" | "dismissed";
  capture?: BrowserSelection;
  conversation_id?: string;
}

export interface BrowserCaptureDraft {
  id: string;
  conversationId: string;
  body: string;
  input: AttachmentInput;
  snapshot: AttachmentSnapshot;
}

export function getBrowserCapture(id: string, signal?: AbortSignal) {
  return request<CaptureReceipt>(`/api/browser-captures/${encodeURIComponent(id)}`, { signal });
}

export function updateBrowserCapture(
  id: string,
  status: "bound" | "accepted" | "dismissed",
  conversationId?: string,
) {
  return request<CaptureReceipt>(`/api/browser-captures/${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, conversation_id: conversationId }),
  });
}

export function selectionInput(selection: BrowserSelection): AttachmentInput {
  const bytes = new TextEncoder().encode(selection.text);
  return {
    name: "Web selection.txt",
    data: btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join("")),
  };
}
