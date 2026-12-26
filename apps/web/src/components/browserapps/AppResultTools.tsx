import { useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";
import { FrontSelect } from "@/components/ui/front-select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAppWorkspace } from "./AppWorkspaceContext";

function sameCopy(copy: BrowserApp, expected: BrowserApp) {
  return copy.enabled && copy.id === expected.id && copy.releaseId === expected.releaseId &&
    copy.generation === expected.generation && copy.revision === expected.revision;
}

function acceptsText(app: BrowserApp) {
  return app.enabled && app.manifest.views?.panel && app.manifest.views.accepts?.includes("text/plain");
}

// Only a user-run action can supply this selection. Never put the selection
// in URLs, storage, query keys, or the current chat.
function ReviewTransfer({ app, text, cancel }: { app: BrowserApp; text: string; cancel: () => void }) {
  const workspace = useAppWorkspace();
  const client = useQueryClient();
  const [options, setOptions] = useState<BrowserApp[]>();
  const [id, select] = useState("");
  const [draft, edit] = useState(text);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const target = options?.find(item => item.id === id);
  const active = useRef(false);
  const panel = workspace?.panel;
  useLayoutEffect(() => {
    let current = true;
    active.current = true;
    void browserApps.list().then(inventory => {
      if (!current) return;
      setOptions(inventory.enabled ? inventory.apps.filter(item => item.id !== app.id && acceptsText(item)) : []);
    }).catch(() => { if (current) setError("Could not check installed apps. Close and try again."); });
    return () => { current = false; active.current = false; };
  }, [app.id]);

  async function confirmTransfer() {
    if (!workspace || !panel || panel.id !== app.id || !target || checking) return;
    setChecking(true);
    try {
      const inventory = await browserApps.list();
      if (!active.current) return;
      if (!inventory.enabled || !inventory.apps.some(item => sameCopy(item, app)) ||
          !inventory.apps.some(item => sameCopy(item, target) && acceptsText(item))) {
        setError("An app changed. Close this review and choose again.");
        return;
      }
      client.setQueryData(["browser-apps"], inventory);
      workspace.open(panel.attach, target.id, false, {
        instanceId: target.id, releaseId: target.releaseId, generation: target.generation,
        revision: target.revision, source: { origin: "passage", text: draft },
      });
    } catch {
      setError("Could not verify both copies. Close and try again.");
    } finally {
      if (active.current) setChecking(false);
    }
  }
  return <section className="grid gap-2 rounded-lg border p-2" aria-label="Review transfer">
    {error ? <p role="alert">{error}</p> : !options ? <p role="status">Checking apps…</p>
      : !options.length ? <p>No other enabled app accepts text in its panel.</p>
      : <>
        <FrontSelect label="Receiving app" value={id} onValueChange={select} disabled={checking}
          options={[{ value: "", label: "Choose an app…" }, ...options.map(item => ({
            value: item.id, label: item.name + " · " + item.manifest.publisher + " · " + item.id.slice(0, 8),
          }))]} />
        <Textarea aria-label="Text to share" disabled={checking} value={draft} onChange={e => edit(e.target.value)} />
        {draft.length > 12000 && <p role="alert">Shorten the text to 12,000 characters.</p>}
        {target && <p>This opens {target.name} in place of {app.name}. The receiving app can read and store this text.
          {target.cloudEnabled && " Cloud access is enabled for this copy."} Cove will leave your chat draft unchanged.</p>}
        <Button size="sm" disabled={!target || !draft.trim() || draft.length > 12000 || checking} onClick={() => void confirmTransfer()}>
          Share text and open
        </Button>
      </>}
    <Button variant="ghost" size="sm" onClick={cancel}>Cancel transfer</Button>
  </section>;
}

export function AppResultTools({ app, text, panel, resume }: {
  app: BrowserApp; text: string; panel: boolean; resume: boolean;
}) {
  const workspace = useAppWorkspace();
  const activation = workspace?.panel?.activation;
  const [review, setReview] = useState<number>();
  const [note, setNote] = useState(() => Array.from(text.replace(/\s+/g, " ").trim()).slice(0,160).join(""));
  const [status, setStatus] = useState("");
  return <div className="mt-3 grid gap-2">
    {resume && <>
      <Input aria-label="Library summary" value={note} maxLength={160} disabled={status === "Saving…"}
        onChange={e => { setStatus(""); setNote(e.target.value); }} />
      <p>Save this summary on this Mac until you replace or clear it. Visible in My apps.</p>
      <Button variant="outline" size="sm" disabled={!note.trim() || status === "Saving…"} onClick={() => {
        setStatus("Saving…");
        void browserApps.note(app, note).then(() => setStatus("Saved on My apps.")).catch(() => setStatus("Could not save. Reopen the app and try again."));
      }}>Show on My apps</Button>
      {status && <p role="status">{status}</p>}
    </>}
    {panel && workspace?.panel?.id === app.id && (review === activation
      ? <ReviewTransfer app={app} text={text} cancel={() => setReview(undefined)} />
      : <Button variant="outline" size="sm" onClick={() => setReview(activation)}>Send to another app</Button>)}
    {!panel && <p>Use App actions in the Chat panel to share text with another app.</p>}
  </div>;
}
