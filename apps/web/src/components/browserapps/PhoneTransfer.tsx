import { useCallback, useEffect, useRef, useState } from "react";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { LocalServiceError } from "@/api/client";
import { ConfirmationDialog } from "@/components/ui/ConfirmationDialog";

type Pairing = {code: string; fingerprint: string};
type Progress = {receipt: number; fields: string[]; message: string; busy: boolean};
type Session = Pairing & {id: string; app: BrowserApp; settle: (receipt: number) => void};
const labels: Record<string,string> = {
  steps: "Steps", kg: "Weight", active: "Active energy", km: "Distance", minutes: "Exercise", photo: "Meal photo",
};

const transferLifetime = 300_000;

// The view may already be gone. Only retry an unapproved discard for this
// exact receiver, never the start or an approved receipt.
async function discardTransfer(owner: BrowserApp, id: string, deadline: number, delay = 1000) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return;
  try {
    await browserApps.rpc(owner, "health.finish", {id, receipt: 0, approved: false},
      AbortSignal.timeout(Math.min(remaining, 5000)));
  } catch (error) {
    if (!(error instanceof LocalServiceError) || error.envelope.error.code !== "service_unavailable") return;
    if (Date.now() + delay < deadline) {
      window.setTimeout(() => void discardTransfer(owner, id, deadline, Math.min(delay * 2, 10_000)), delay);
    }
  }
}

function TransferDialog({session}: {session: Session}) {
  const [state, setState] = useState<Progress>();
  const [remaining, setRemaining] = useState(300);
  useEffect(() => {
    const deadline = Date.now() + transferLifetime;
    const controller = new AbortController();
    const {signal} = controller;
    let checking = false;
    async function refresh() {
      const seconds = Math.ceil((deadline - Date.now()) / 1000);
      if (seconds <= 0) return session.settle(0);
      setRemaining(seconds);
      if (checking) return;
      checking = true;
      try {
        const progress = await browserApps.rpc<Progress>(session.app, "health.status", {id: session.id}, signal);
        if (!signal.aborted) setState(progress);
      } catch {
        if (!signal.aborted) setState({receipt: 0, fields: [], busy: true, message: "Receiver unavailable. Cancel and start a new transfer."});
      } finally {
        checking = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [session]);
  const fields = state?.fields.map(key => labels[key]).join(", ");
  return <ConfirmationDialog open title={"Pairing code · " + session.code}
    description={[
      "Run the iPhone shortcut on the same Wi-Fi. Verify this SSH fingerprint before accepting:",
      session.fingerprint, "",
      state?.message || "Waiting for a shortcut…",
      fields ? "Received: " + fields : "Nothing received yet.",
      "Time left: " + Math.floor(remaining/60) + ":" + String(remaining%60).padStart(2,"0"),
      "", "Share all received items with " + session.app.name + " for review, or cancel to discard them.",
    ].join("\n")}
    confirmLabel="Share received data" confirmDisabled={!fields || state?.busy}
    onCancel={() => session.settle(0)} onConfirm={() => session.settle(state?.receipt ?? 0)} />;
}

export function usePhoneTransfer(app: BrowserApp) {
  const [session, setSession] = useState<Session>();
  const latest = useRef(app);
  latest.current = app;
  useEffect(() => {
    if (session && session.app.revision !== app.revision) session.settle(0);
  }, [app.revision, session]);
  const receive = useCallback(async (owner: BrowserApp, signal: AbortSignal) => {
    const id = crypto.randomUUID();
    const deadline = Date.now() + transferLifetime;
    const current = () => !signal.aborted && latest.current.id === owner.id &&
      latest.current.revision === owner.revision && latest.current.generation === owner.generation;
    if (!current()) return null;
    let pairing: Pairing;
    const start = new AbortController();
    const cancelStart = () => start.abort();
    const timer = window.setTimeout(cancelStart, 15_000);
    signal.addEventListener("abort", cancelStart, {once: true});
    try {
      pairing = await browserApps.rpc<Pairing>(owner, "health.start", {id, approved: true}, start.signal);
    } catch (error) {
      // The receiver may be live even if the start reply was lost. Discard only
      // this request, independently of the aborted view and without sharing.
      await discardTransfer(owner, id, deadline);
      throw error;
    } finally {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", cancelStart);
    }
    let receipt = 0;
    if (current()) {
      receipt = await new Promise<number>(resolve => {
        const cancel = () => settle(0);
        const settle = (version: number) => {
          signal.removeEventListener("abort", cancel);
          setSession(undefined);
          resolve(current() ? version : 0);
        };
        signal.addEventListener("abort", cancel, {once: true});
        setSession({...pairing, id, app: owner, settle});
      });
    }
    try {
      const result = await browserApps.rpc(owner, "health.finish", {id, receipt, approved: receipt > 0},
        AbortSignal.timeout(15_000));
      return receipt > 0 && current() ? result : null;
    } catch (error) {
      if (error instanceof LocalServiceError && error.envelope.error.code === "service_unavailable") {
        await discardTransfer(owner, id, deadline);
      }
      throw error;
    }
  }, []);
  return {receive, transferDialog: session && <TransferDialog session={session} />};
}
