import { type ChromePairing } from "@/api/chrome-extension";
import { useChromeExtension } from "@/api/hooks/useChromeExtension";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export function ChromeExtensionSettings({ setup = false }: { setup?: boolean } = {}) {
  const [pairing, setPairing] = useState<ChromePairing>();
  const [feedback, setFeedback] = useState("");
  const { busy, createPairing, revokeAccess } = useChromeExtension();
  const code = pairing?.code;

  useEffect(() => {
    if (!pairing) return;
    const timeout = window.setTimeout(() => setPairing(undefined), pairing.expires_in * 1000);
    return () => window.clearTimeout(timeout);
  }, [pairing]);

  async function createCode() {
    setPairing(undefined);
    setFeedback("");
    try {
      setPairing(await createPairing());
    } catch {
      setFeedback("Could not create a pairing code. Open Cove from the Launcher and try again.");
    }
  }

  async function revoke() {
    setFeedback("");
    try {
      await revokeAccess();
      setPairing(undefined);
      setFeedback("Chrome access revoked.");
    } catch {
      setFeedback("Could not revoke Chrome access. Try again.");
    }
  }

  async function copyCode() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setFeedback("Pairing code copied.");
    } catch {
      setFeedback("Select and copy the pairing code.");
    }
  }

  return (
    <section aria-labelledby="chrome-extension-heading" className={setup ? "grid gap-3" : "mt-6 grid gap-3 border-t pt-5"}>
      <h3 className={setup ? "sr-only" : "scroll-mt-5 text-base font-semibold"} id="chrome-extension-heading" data-setting="chrome" tabIndex={-1}>Chrome extension</h3>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {setup
          ? "Open a website in Chrome and choose Extensions → Ask Cove. If already connected, go straight to Apps. Otherwise, create a code and paste it into Ask Cove."
          : "Ask Cove uses a local model selected in Chrome. Changing it leaves your chat models here unchanged."}
        {" "}Pairing a new browser replaces the previous connection.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={createCode}>
          Create pairing code
        </Button>
        {!setup && <Button type="button" variant="outline" disabled={busy} onClick={revoke}>
          Revoke Chrome access
        </Button>}
      </div>
      {code ? (
        <div className="grid gap-2">
          <label className="grid gap-1">
            Pairing code
            <Input readOnly value={code} onFocus={(event) => event.target.select()} />
          </label>
          <p>Paste this code into the Ask Cove side panel within five minutes.</p>
          <Button className="justify-self-start" type="button" variant="outline" onClick={copyCode}>
            Copy code
          </Button>
        </div>
      ) : null}
      {feedback ? <p role="status">{feedback}</p> : null}
    </section>
  );
}
