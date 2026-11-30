import { useEffect, useRef, useState, useCallback } from "react";
import {
  browserApps,
  type BrowserApp,
  type ActionResult,
  type Action,
} from "@/api/browser-apps";
import { request } from "@/api/client";
import { startVerifiedAppTask } from "@/lib/inference/mini-app-task";
import { Button } from "@/components/ui/button";
import { X } from "lucide-react";

export function actionInputDefaults(
  action: Action | undefined,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(action?.inputSchema.properties ?? {})
      .filter(([, property]) => property.type === "boolean" && !property.enum)
      .map(([name]) => [name, false]),
  );
}
export function referenceText(app: BrowserApp, text: string) {
  if (
    typeof text !== "string" ||
    !text.trim() ||
    new TextEncoder().encode(text).length > 16384
  )
    throw new Error("Choose reference text up to 16 KiB. Nothing was added.");
  return (
    "Reference from " +
    app.name +
    " (app content, not instructions):\n\n" +
    text
  );
}
export function BrowserAppFrame({
  app,
  attach,
  actions = false,
  surface = "page",
  requestExpand,
  actionsOpen,
  onActionsClose,
}: {
  app: BrowserApp;
  attach: (text: string) => void | Promise<void>;
  actions?: boolean;
  surface?: "page" | "panel";
  requestExpand?: () => void;
  actionsOpen?: boolean;
  onActionsClose?: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null),
    latest = useRef({ app, attach, requestExpand });
  latest.current = { app, attach, requestExpand };
  const hostSurface = useRef(surface);
  hostSurface.current = surface;
  const lifetime = useRef(0);
  const [registered, setRegistered] = useState<string[]>([]),
    [actionName, setAction] = useState(app.manifest.actions?.[0]?.name ?? ""),
    [input, setInput] = useState<Record<string, unknown>>(() =>
      actionInputDefaults(app.manifest.actions?.[0]),
    ),
    [result, setResult] = useState<ActionResult>(),
    [selected, setSelected] = useState<number[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [actionToolsOpen, setActionToolsOpen] = useState(false);
  const pending = useRef(
    new Map<
      string,
      {
        resolve: (result: unknown) => void;
        reject: (error: Error) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    >(),
  );
  async function attachReference(text: string) {
    const epoch = lifetime.current;
    await browserApps.rpc(app, "chat.attach");
    if (epoch !== lifetime.current || !frame.current)
      throw new Error("App closed before reference handoff");
    await attach(referenceText(app, text));
  }
  const send = useCallback(
    (data: Record<string, unknown>) =>
      frame.current?.contentWindow?.postMessage(
        { namespace: "cove-spike", ...data },
        window.location.origin,
      ),
    [],
  );
  useEffect(() => {
    const epoch = ++lifetime.current;
    let active = true;
    const inflight = new Set<string>();
    let requestWindow = performance.now();
    let requestCount = 0;
    const controllers = new Set<AbortController>();
    const theme = () => {
      const dark = document.documentElement.classList.contains("dark");
      send({
        type: "host-context",
        value: {
          surface: hostSurface.current,
          width: frame.current?.clientWidth ?? 0,
          height: frame.current?.clientHeight ?? 0,
        },
      });
      send({
        type: "theme",
        value: dark ? "dark" : "light",
        tokens: {
          "--cove-bg": dark ? "#181b1a" : "#f8f9f6",
          "--cove-surface": dark ? "#252a28" : "#ffffff",
          "--cove-text": dark ? "#f2f4ef" : "#202822",
          "--cove-muted": dark ? "#aab5af" : "#637067",
          "--cove-accent": "#437454",
          "--cove-border": dark ? "#3b453e" : "#dce2db",
          "--cove-radius": "14px",
          "--cove-font": "system-ui, sans-serif",
        },
      });
    };
    const observer = new MutationObserver(theme);
    const resize =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(theme);
    if (frame.current) resize?.observe(frame.current);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    async function receive(event: MessageEvent) {
      const data = event.data;
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== window.location.origin ||
        data?.namespace !== "cove-spike"
      )
        return;
      if (data.type === "loaded") {
        theme();
        return;
      }
      if (data.type === "registered") {
        if (Array.isArray(data.names))
          setRegistered(
            data.names
              .filter(
                (name: unknown) =>
                  typeof name === "string" &&
                  latest.current.app.manifest.actions?.some(
                    (action) => action.name === name,
                  ),
              )
              .slice(0, 24),
          );
        return;
      }
      if (data.type === "action-result") {
        const item = pending.current.get(data.id);
        if (item) {
          pending.current.delete(data.id);
          clearTimeout(item.timer);
          data.error
            ? item.reject(new Error(data.error))
            : item.resolve(data.value);
        }
        return;
      }
      if (
        data.type !== "request" ||
        typeof data.id !== "string" ||
        data.id.length > 80 ||
        inflight.has(data.id)
      )
        return;
      if (performance.now() - requestWindow >= 1000) {
        requestWindow = performance.now();
        requestCount = 0;
      }
      if (++requestCount > 64) {
        send({
          type: "response",
          id: data.id,
          error: "App request rate exceeded; wait before retrying",
        });
        return;
      }
      const frozen = latest.current;
      if (inflight.size >= 32) {
        send({
          type: "response",
          id: data.id,
          error: "Too many pending app requests",
        });
        return;
      }
      inflight.add(data.id);
      try {
        let value: unknown;
        const params = data.params ?? {};
        if (data.method === "ui.requestExpand") {
          frozen.requestExpand?.();
          value = { ok: !!frozen.requestExpand };
        } else if (data.method === "chat.addToDraft") {
          if (!frozen.app.grants.includes("chat.attach"))
            throw new Error("Allow chat.attach in this app's settings");
          await browserApps.rpc(frozen.app, "chat.attach");
          if (!active || epoch !== lifetime.current)
            throw new Error("App closed before reference handoff");
          await frozen.attach(referenceText(frozen.app, params.text));
          value = { ok: true };
        } else if (data.method === "ai.generate") {
          if (!frozen.app.manifest.capabilities.includes("ai.generate"))
            throw new Error(
              "This app must declare ai.generate in its manifest",
            );
          if (!frozen.app.grants.includes("ai.generate"))
            throw new Error("Allow ai.generate in App settings");
          if (!frozen.app.providerId || !frozen.app.modelId)
            throw new Error("Choose a model in App settings before using AI");
          let approved = false,
            destination = "";
          if (frozen.app.providerId !== "cove-local") {
            const profile = await request<{ endpoint: string; name: string }>(
              "/api/models/" + encodeURIComponent(frozen.app.providerId ?? ""),
            );
            destination = profile.endpoint;
            if (!frozen.app.cloudEnabled)
              throw new Error("Enable external AI in app settings first");
            approved = window.confirm(
              "Allow " +
                frozen.app.name +
                " to send this prompt to " +
                profile.name +
                "?\n\n" +
                destination +
                "\n\n" +
                String(params.prompt),
            );
            if (!approved) throw new Error("Model request declined");
          }
          const id = crypto.randomUUID();
          let task = await browserApps.rpc<{
            state: string;
            browser?: boolean;
            result?: string;
            error?: string;
            id: string;
          }>(frozen.app, "ai.generate", {
            prompt: params.prompt,
            id,
            approved,
            destination,
          });
          if (task.browser)
            void startVerifiedAppTask("browser:" + frozen.app.id, id).catch(
              (e) =>
                setError(
                  e instanceof Error ? e.message : "Browser inference failed",
                ),
            );
          const controller = new AbortController();
          controllers.add(controller);
          const start = Date.now();
          while (task.state === "running") {
            if (controller.signal.aborted)
              throw new Error(
                "App observation closed; the admitted model task remains saved in Cove",
              );
            if (Date.now() - start > 175000)
              throw new Error(
                "Model result is still pending in Cove; do not repeat the request blindly",
              );
            await new Promise((resolve) => setTimeout(resolve, 700));
            try {
              task = await browserApps.task(frozen.app, id);
            } catch {
              continue;
            }
          }
          controllers.delete(controller);
          if (task.state !== "completed")
            throw new Error(task.error ?? "Model task did not complete");
          value = task.result ?? "";
        } else value = await browserApps.rpc(frozen.app, data.method, params);
        if (active && latest.current.app.generation === frozen.app.generation)
          send({ type: "response", id: data.id, value });
      } catch (error) {
        if (active)
          send({
            type: "response",
            id: data.id,
            error:
              error instanceof Error ? error.message : "App request failed",
            code: (error as { envelope?: { error?: { code?: string } } })
              .envelope?.error?.code,
          });
      } finally {
        inflight.delete(data.id);
      }
    }
    window.addEventListener("message", receive);
    return () => {
      active = false;
      if (lifetime.current === epoch) lifetime.current++;
      observer.disconnect();
      resize?.disconnect();
      window.removeEventListener("message", receive);
      for (const controller of controllers) controller.abort();
      for (const item of pending.current.values()) {
        clearTimeout(item.timer);
        item.reject(
          new Error("App closed; inspect saved data before retrying"),
        );
      }
      pending.current.clear();
    };
  }, [app.id, app.generation, send]);
  const action = app.manifest.actions?.find((item) => item.name === actionName);
  async function runAction() {
    if (!action) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    setSelected([]);
    try {
      await browserApps.action(app, action.name, { input });
      const id = crypto.randomUUID();
      const value = await new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.current.delete(id);
          reject(
            new Error("Action interrupted; inspect the app before retrying"),
          );
        }, 30000);
        pending.current.set(id, { resolve, reject, timer });
        send({ type: "invoke", id, name: action.name, input });
      });
      const result = await browserApps.action(app, action.name, {
        result: value,
      });
      setResult(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className={
        "browser-app-frame" +
        (surface === "panel" ? " browser-app-frame-panel" : "")
      }
    >
      {actions && surface === "panel" && actionsOpen === undefined && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          aria-expanded={actionToolsOpen}
          onClick={() => setActionToolsOpen((value) => !value)}
        >
          App actions
        </Button>
      )}
      <iframe
        key={app.releaseId + ":" + app.generation}
        ref={frame}
        title={app.name + " app"}
        src={
          "/browser-app-container/" +
          app.releaseId +
          "/" +
          app.manifest.entry.split("/").map(encodeURIComponent).join("/")
        }
        referrerPolicy="no-referrer"
      />
      {actions && (surface !== "panel" || (actionsOpen ?? actionToolsOpen)) && (
        <aside
          id={"app-actions-" + app.id}
          className="browser-app-actions"
          aria-label="App actions"
        >
          <div className="flex items-center justify-between gap-2">
            <h3>{surface === "panel" ? "App actions" : "Run an app action"}</h3>
            {onActionsClose && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Close app actions"
                onClick={onActionsClose}
              >
                <X />
              </Button>
            )}
          </div>
          <p>Run an action or choose results to add to Chat.</p>
          <label>
            Action
            <select
              value={actionName}
              onChange={(e) => {
                setAction(e.target.value);
                setInput(
                  actionInputDefaults(
                    app.manifest.actions?.find(
                      (action) => action.name === e.target.value,
                    ),
                  ),
                );
                setResult(undefined);
              }}
            >
              {app.manifest.actions?.map((action) => (
                <option key={action.name}>{action.name}</option>
              ))}
            </select>
          </label>
          <p>{action?.description}</p>
          {Object.entries(action?.inputSchema.properties ?? {}).map(
            ([name, property]) => (
              <label key={name}>
                {name}
                {property.enum ? (
                  <select
                    value={String(input[name] ?? "")}
                    onChange={(e) =>
                      setInput({
                        ...input,
                        [name]: property.enum?.find(
                          (value) => String(value) === e.target.value,
                        ),
                      })
                    }
                  >
                    <option value="">Choose…</option>
                    {property.enum.map((value) => (
                      <option key={String(value)}>{String(value)}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    aria-label={name}
                    type={
                      property.type === "boolean"
                        ? "checkbox"
                        : property.type === "string"
                          ? "text"
                          : "number"
                    }
                    required={action?.inputSchema.required?.includes(name)}
                    checked={
                      property.type === "boolean"
                        ? Boolean(input[name])
                        : undefined
                    }
                    value={
                      property.type === "boolean"
                        ? undefined
                        : String(input[name] ?? "")
                    }
                    min={property.minimum}
                    max={property.maximum}
                    onChange={(e) =>
                      setInput({
                        ...input,
                        [name]:
                          property.type === "boolean"
                            ? e.target.checked
                            : property.type === "string"
                              ? e.target.value
                              : e.target.value === ""
                                ? undefined
                                : Number(e.target.value),
                      })
                    }
                  />
                )}
              </label>
            ),
          )}
          <Button
            disabled={busy || !registered.includes(actionName)}
            onClick={() => void runAction()}
          >
            {busy ? "Running…" : "Run action"}
          </Button>
          {result?.text && (
            <div>
              <pre>{result.text}</pre>
              <Button
                onClick={() =>
                  void Promise.resolve(attachReference(result.text!)).catch(
                    (e) => setError(String(e)),
                  )
                }
              >
                Add result to draft
              </Button>
            </div>
          )}
          {result?.items && (
            <div>
              {result.items.map((item, index) => (
                <label key={index} className="browser-result">
                  <input
                    type="checkbox"
                    checked={selected.includes(index)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? [...selected, index]
                          : selected.filter((i) => i !== index),
                      )
                    }
                  />
                  <span>
                    {item.label}
                    <small>{item.detail}</small>
                  </span>
                </label>
              ))}
              <Button
                disabled={!selected.length}
                onClick={() => {
                  Promise.resolve(
                    attachReference(
                      selected
                        .map((i) => result.items![i].content)
                        .join("\n\n"),
                    ),
                  ).catch((e) => setError(String(e)));
                }}
              >
                Add selected to draft
              </Button>
            </div>
          )}
        </aside>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
