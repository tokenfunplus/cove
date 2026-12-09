import { request } from "./client";

export type ChromePairing = { code: string; expires_in: number };

export function createChromePairing() {
  return request<ChromePairing>("/api/chrome-extension", { method: "POST" });
}

export function revokeChromeAccess() {
  return request<void>("/api/chrome-extension", { method: "DELETE" });
}
