import { useEffect, useState } from "react";
import {
  desktopConnections, pairDesktopApp, revokeDesktopApp,
  type DesktopCapability, type DesktopConnection,
} from "@/api/desktop-connections";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

const toolLabels: Record<DesktopCapability, string> = {
  ocr: "Text recognition (OCR)",
  transcribe: "Audio transcription",
  image: "Image generation",
  search: "Document search",
  speech: "Local voice synthesis",
  vision: "Local image understanding",
  timing: "On-device word timing (installed languages)",
};
const tools = Object.keys(toolLabels) as DesktopCapability[];
// Catch short-lived clients without indefinitely renewing the browser session.
const followUpDelays = [2000, 8000, 20000];

export function DesktopAppSettings() {
  const [connections, setConnections] = useState<DesktopConnection[]>([]);
  const [label, setLabel] = useState("");
  const [capabilities, setCapabilities] = useState<DesktopCapability[]>([]);
  const [pairing, setPairing] = useState<{ connection: DesktopConnection; code?: string; copyFeedback?: string }>();
  const pending = pairing?.connection;
  const [message, setMessage] = useState<string | { pairedId: string }>("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const onReturn = () => {
      if (!document.hidden) setRefresh(n => n + 1);
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, []);

  // Keep the one-time code in this view only. Poll while it is pending.
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    let timer: number;
    let followUp = 0;
    let failures = 0;
    let lastRead = 0;
    async function load() {
      try {
        const items = await desktopConnections(controller.signal);
        if (controller.signal.aborted) return;
        failures = 0;
        setFailed(false);
        setConnections(items);
        if (pending) {
          const current = items.find(item => item.id === pending.id);
          if (!current?.pending) {
            setPairing(undefined);
            // A single-use client can pair and disconnect between two reads.
            setMessage(current ? { pairedId: current.id } : "This pairing code is no longer active.");
          } else if (current.awaiting_confirmation && !pending.awaiting_confirmation) {
            // The app consumed the code. Track its shorter confirmation deadline.
            setPairing({ connection: current });
            setMessage("");
          } else {
            timer = window.setTimeout(load, 2000);
          }
        } else if (items.length) {
          // Recheck a slot that expired in transit once, even on the last follow-up.
          const now = Date.now();
          // Date.parse truncates the service's sub-millisecond timestamps.
          const expiries = items.map(item => Date.parse(item.expires_at) + 1).filter(time => time > lastRead);
          lastRead = now;
          const delay = Math.min(followUpDelays[followUp++] ?? Infinity, Math.max(2000, Math.min(...expiries) - now));
          if (Number.isFinite(delay)) timer = window.setTimeout(load, delay);
        }
      } catch {
        if (controller.signal.aborted) return;
        setFailed(true);
        // Keep polling a pending code until its deadline. Retry other reads only once.
        if (pending || failures === 0) {
          const delay = followUpDelays[Math.min(failures++, followUpDelays.length - 1)];
          timer = window.setTimeout(load, delay);
        }
      }
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [busy, pending, refresh]);

  useEffect(() => {
    if (!pending) return;
    const delay = Date.parse(pending.expires_at) - Date.now();
    const timer = window.setTimeout(() => setPairing(undefined), delay);
    return () => window.clearTimeout(timer);
  }, [pending]);

  async function change(id?: string) {
    setBusy(true);
    setMessage("");
    try {
      if (id) {
        await revokeDesktopApp(id);
        if (id === pairing?.connection.id) setPairing(undefined);
        setConnections(items => items.filter(item => item.id !== id));
        setMessage("Desktop access revoked.");
      } else {
        const created = await pairDesktopApp(label.trim(), capabilities);
        setPairing(created);
        setConnections(items => [...items, created.connection]);
        setLabel("");
        setCapabilities([]);
      }
    } catch {
      setMessage(id ? "Could not revoke access. Try again." : "Could not create a code. Open Cove from the Launcher and check your connections.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!pairing?.code) return;
    setMessage("");
    let copyFeedback: string;
    try {
      await navigator.clipboard.writeText(pairing.code);
      copyFeedback = "Desktop code copied.";
    } catch {
      copyFeedback = "Select and copy the code.";
    }
    setPairing(current => current === pairing ? { ...current, copyFeedback } : current);
  }

  const status = typeof message === "string" ? message || pairing?.copyFeedback :
    connections.some(item => item.id === message.pairedId) ? "Desktop app connected." : "Desktop app disconnected.";

  return (
    <section aria-labelledby="desktop-apps-heading" className="mt-6 grid gap-3 border-t pt-5">
      <h3 id="desktop-apps-heading" data-setting="desktop-apps" className="scroll-mt-5 text-base font-semibold" tabIndex={-1}>Desktop apps</h3>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Paired apps can list and run local chat models for up to 12 hours or until Cove restarts.
        Cove keeps these requests out of chat history. Pairing gives no access to your chats, files or Cove document library.
      </p>
      {pairing?.code && (
        <div className="grid gap-2">
          <p className="text-sm">Paste this code only into the app you trust. The first app to use it gets access. It expires in five minutes.</p>
          <Input aria-label="Desktop pairing code" readOnly value={pairing.code} onFocus={event => event.target.select()} />
          <Button className="justify-self-start" type="button" variant="outline" onClick={copy}>Copy desktop code</Button>
        </div>
      )}
      {!pairing && (
        <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void change(); }}>
          <fieldset aria-describedby="desktop-tools-detail">
            <legend className="text-sm font-medium">Optional tools</legend>
            <p id="desktop-tools-detail" className="mt-1 text-xs leading-relaxed text-muted-foreground">
              These tools run local models on data the app supplies. To change permissions, revoke access and pair again.
            </p>
            <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
              {tools.map(tool => (
                <label key={tool} className="flex items-center gap-2">
                  <Checkbox checked={capabilities.includes(tool)} disabled={busy}
                    onCheckedChange={checked => setCapabilities(items =>
                      checked === true ? [...items, tool] : items.filter(item => item !== tool)
                    )} />
                  {toolLabels[tool]}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid min-w-0 flex-1 gap-1 text-sm">Connection name
              <Input autoComplete="off" disabled={busy} maxLength={64} placeholder="e.g. Writing assistant" value={label} onChange={event => setLabel(event.target.value)} />
            </label>
            <Button type="submit" disabled={!label.trim() || busy || connections.length >= 8}>Create desktop code</Button>
          </div>
        </form>
      )}
      {connections.length >= 8 && <p className="text-sm">Revoke one connection to add another.</p>}
      {connections.map(item => (
        <div key={item.id} className="flex items-center justify-between gap-3 text-sm">
          <div className="min-w-0 break-words">
            <strong>{item.label}</strong>
            <p className="text-xs text-muted-foreground">
              {["Local chat", ...(item.capabilities ?? []).map(tool => toolLabels[tool] ?? tool)].join(" · ")}
            </p>
            <p className="text-xs text-muted-foreground">{item.awaiting_confirmation ? "Awaiting confirmation" : item.pending ? "Pending" : "Connected"} · Expires {new Date(item.expires_at).toLocaleString()}</p>
          </div>
          <Button type="button" size="sm" variant="outline" aria-label={"Revoke " + item.label} disabled={busy} onClick={() => change(item.id)}>Revoke</Button>
        </div>
      ))}
      {failed && <p className="text-sm">Could not load desktop connections.</p>}
      {(failed || connections.length > 0) && <Button className="justify-self-start" variant="ghost" size="sm" type="button" disabled={busy} onClick={() => setRefresh(n => n + 1)}>Refresh connections</Button>}
      {status && <p role="status" className="text-sm">{status}</p>}
    </section>
  );
}
