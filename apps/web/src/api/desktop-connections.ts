import { request } from "./client";

export type DesktopCapability = "ocr" | "transcribe" | "image" | "search" | "speech" | "vision" | "timing";
export type DesktopConnection = {
  id: string;
  label: string;
  expires_at: string;
  pending: boolean;
  awaiting_confirmation?: boolean;
  capabilities?: DesktopCapability[];
};
export type DesktopPairing = { connection: DesktopConnection; code: string };

const path = "/api/desktop-connections";

export function desktopConnections(signal: AbortSignal) {
  return request<DesktopConnection[]>(path, { signal });
}

export function pairDesktopApp(label: string, capabilities: DesktopCapability[]) {
  return request<DesktopPairing>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label, capabilities }),
  });
}

export function revokeDesktopApp(id: string) {
  return request<void>(path + "/" + encodeURIComponent(id), { method: "DELETE" });
}
