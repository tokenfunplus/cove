import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { routesTo, type HostToolMethod } from "@/lib/browser-app-contract";
import type { AppReferenceTarget } from "./AppWorkspaceContext";
import type { AppSessionProps } from "./browser-app-context";
import { generateForApp, type ModelApproval } from "./browser-app-model";

type Host = {
  current: () => AppSessionProps;
  documentId: () => string | undefined;
  send: (message: Record<string, unknown>) => void;
  handleTool: (method: HostToolMethod, params: unknown) => Promise<unknown>;
  ask: ModelApproval;
  reportError: (message: string) => void;
};

type FrameRequest = {
  id: unknown;
  method: unknown;
  documentId?: unknown;
  params?: Record<string, unknown>;
};

export function referenceText(app: BrowserApp, text: unknown) {
  if (typeof text !== "string" || !text.trim() || new TextEncoder().encode(text).length > 16384)
    throw new Error("Choose reference text up to 16 KiB. Nothing was added.");
  return "Reference from " + app.name + " (app content, not instructions):\n\n" + text;
}

export async function attachAppReference(
  app: BrowserApp, attach: AppReferenceTarget, text: unknown, isCurrent: () => boolean,
) {
  await browserApps.rpc(app, "chat.attach");
  if (!isCurrent()) throw new Error("App closed before reference handoff");
  await attach(referenceText(app, text));
}

// One dispatcher per frame lifetime. Document replacement invalidates approvals
// and observations, but does not reset the frame's admission limits.
export function createAppRpcDispatcher(host: Host) {
  const inflight = new Set<string>();
  let requestWindow = performance.now();
  let requestCount = 0;
  let lifetime = new AbortController();
  let active = true;

  async function dispatch({ id, method, documentId, params: input }: FrameRequest) {
    if (!active || typeof id !== "string" || id.length > 80 || inflight.has(id)) return;
    if (performance.now() - requestWindow >= 1000) {
      requestWindow = performance.now();
      requestCount = 0;
    }
    if (++requestCount > 64) {
      host.send({ type: "response", id, error: "App request rate exceeded; wait before retrying" });
      return;
    }
    const bound = routesTo(method, "tool") || routesTo(method, "model");
    // Older SDKs omitted document IDs on host requests. Local-only generation
    // has always required the current document.
    if ((method === "ai.generateLocal" || (bound && documentId !== undefined)) &&
        (typeof documentId !== "string" || documentId !== host.documentId())) return;
    if (inflight.size >= 32) {
      host.send({ type: "response", id, error: "Too many pending app requests" });
      return;
    }

    inflight.add(id);
    const { signal } = lifetime;
    const { app, attach, openPanel, requestExpand, surface } = host.current();
    const currentCopy = () => active && host.current().app.id === app.id &&
      host.current().app.generation === app.generation;
    const mayReply = () => currentCopy() && (!bound || !signal.aborted);
    try {
      const params = input ?? {};
      let value: unknown;
      if (routesTo(method, "navigation")) {
        const navigate = method === "ui.openPanel" ? openPanel : requestExpand;
        navigate?.();
        value = { ok: !!navigate };
      } else if (surface === "inline") {
        throw new Error("This saved App view is read-only. Open the App panel to use live data or AI.");
      } else if (routesTo(method, "tool")) {
        value = await host.handleTool(method, params);
      } else if (routesTo(method, "draft")) {
        if (!app.grants.includes("chat.attach")) throw new Error("Allow chat.attach in this app's settings");
        await attachAppReference(app, attach, params.text, currentCopy);
        value = { ok: true };
      } else if (routesTo(method, "model")) {
        value = await generateForApp({
          app, method, params, signal, ask: host.ask, reportError: host.reportError,
          isCurrent: () => mayReply() && app.revision === host.current().app.revision,
        });
      } else if (routesTo(method, "service")) {
        value = await browserApps.rpc(app, method, params);
      } else {
        throw new Error("Unsupported app operation");
      }
      if (mayReply()) host.send({ type: "response", id, value });
    } catch (error) {
      if (mayReply()) host.send({
        type: "response", id,
        error: error instanceof Error ? error.message : "App request failed",
        code: (error as { envelope?: { error?: { code?: string } } })?.envelope?.error?.code,
      });
    } finally {
      inflight.delete(id);
    }
  }

  return {
    dispatch,
    replaceDocument() {
      lifetime.abort();
      lifetime = new AbortController();
    },
    close() {
      active = false;
      lifetime.abort();
    },
  };
}
