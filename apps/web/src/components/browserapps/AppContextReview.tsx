import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { Checkbox } from "@/components/ui/checkbox";
import { useEffect, useRef, useState } from "react";
import {
  browserApps,
  type ActionResult,
  type BrowserApp,
} from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import type { AppReferenceTarget } from "./AppWorkspaceContext";

export function AppContextReview({
  app,
  registered,
  invoke,
  attach,
  close,
}: {
  app: BrowserApp;
  registered: string[];
  invoke: (
    name: string,
    input: Record<string, unknown>,
  ) => Promise<ActionResult>;
  attach: AppReferenceTarget;
  close: () => void;
}) {
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [result, setResult] = useState<ActionResult>();
  const [selected, setSelected] = useState<number[]>([]);
  const [includeText, setIncludeText] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const action = app.manifest.assistant?.contextAction;
  const permitted = app.grants.includes("chat.attach");
  async function capture() {
    if (!action) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    setSelected([]);
    setIncludeText(false);
    try {
      setResult(await invoke(action, {}));
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "App context could not load",
      );
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const chosen: ActionResult = result?.items
        ? { items: result.items.filter((_, index) => selected.includes(index)) }
        : { text: includeText ? (result?.text ?? "") : "" };
      const reference = await browserApps.context(app, chosen);
      if (!active.current) throw new Error("App closed before context handoff");
      await attach("", reference);
      if (active.current) close();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "App context could not be attached",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onClose={() => {
        if (!busy) close();
      }}
      label="Review App context"
      layer="app"
      className="fixed inset-0 flex items-center justify-center p-3 sm:p-6"
    >
      <DialogOverlay />
      <DialogContent className="flex max-h-[85dvh] w-[min(92vw,42rem)] flex-col gap-4 overflow-auto rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Use {app.name} in Chat</h2>
          <Button variant="ghost" disabled={busy} onClick={close}>
            Close
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Only the App description, author guide and records you select below
          will be shared with the models you send to. Review the saved source
          before sending. No message is sent now.
        </p>
        <p>{app.manifest.description || "This app has no description."}</p>
        {app.assistantGuide && (
          <Disclosure className="rounded-xl border p-3 text-sm">
            <DisclosureTrigger>Author guide · reference material</DisclosureTrigger>
            <DisclosureContent>
              <pre className="mt-3 whitespace-pre-wrap break-words font-sans">
                {app.assistantGuide}
              </pre>
            </DisclosureContent>
          </Disclosure>
        )}
        {!!app.manifest.assistant?.fields?.length && (
          <Disclosure className="text-sm">
            <DisclosureTrigger>Data fields</DisclosureTrigger>
            <DisclosureContent>
              <dl>
                {app.manifest.assistant.fields.map((field) => (
                  <div key={field.name} className="mt-2">
                    <dt className="font-medium">{field.name}</dt>
                    <dd>{field.description}</dd>
                  </div>
                ))}
              </dl>
            </DisclosureContent>
          </Disclosure>
        )}
        {action ? (
          <div className="space-y-3">
            <Button
              variant="outline"
              disabled={busy || !registered.includes(action) || !permitted}
              onClick={() => void capture()}
            >
              {busy
                ? "Preparing…"
                : result
                  ? "Refresh records"
                  : "Load records for review"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Runs the App's declared context action in its visible panel.
              Nothing is selected automatically.
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            This app has no context action. You can attach its description and
            guide, or choose data with App actions.
          </p>
        )}
        {result?.text !== undefined && (
          <label className="flex items-start gap-3 rounded-xl border p-3">
            <Checkbox
              checked={includeText}
              disabled={busy}
              onCheckedChange={(state) => setIncludeText(state === true)}
            />
            <pre className="whitespace-pre-wrap break-words font-sans text-sm">
              {result.text || "No records returned."}
            </pre>
          </label>
        )}
        {result?.items?.map((item, index) => (
          <label
            key={index}
            className="flex items-start gap-3 rounded-xl border p-3"
          >
            <Checkbox
              checked={selected.includes(index)}
              disabled={busy}
              onCheckedChange={(state) =>
                setSelected((current) =>
                  state === true
                    ? [...current, index]
                    : current.filter((value) => value !== index),
                )
              }
            />
            <span className="min-w-0 whitespace-pre-wrap break-words text-sm">
              <b className="block">{item.label}</b>
              {item.detail && (
                <span className="block text-muted-foreground">
                  {item.detail}
                </span>
              )}
              <span className="block">{item.content}</span>
            </span>
          </label>
        ))}
        {result?.items?.length === 0 && (
          <p role="status">
            No records returned. You can still attach the App guide.
          </p>
        )}
        {!permitted && (
          <p role="alert">
            Allow chat.attach in App settings before adding context.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button disabled={busy || !permitted} onClick={() => void confirm()}>
          Attach{" "}
          {selected.length
            ? `${selected.length} selected ${selected.length === 1 ? "record" : "records"}`
            : result?.text && includeText
              ? "reviewed text"
              : "App guide"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
