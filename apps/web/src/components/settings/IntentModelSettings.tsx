import { useState } from "react";
import type { IntentModelStatus } from "@cove/api-contract";
import { localSuggestions } from "@/api/local-suggestions";
import { Button } from "@/components/ui/button";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";

type Action = "status" | "update" | "restore";

export function IntentModelSettings() {
  const [model, setModel] = useState<IntentModelStatus>();
  const [pending, setPending] = useState<Action>();
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);

  async function run(action: Action) {
    if (pending) return;
    setPending(action);
    setMessage("");
    setFailed(false);
    try {
      const next = await localSuggestions.intentModel(action);
      setModel(next);
      if (action === "update") {
        setMessage(model && model.revision < next.revision ? "Update installed." : "Cove Intent is up to date.");
      } else if (action === "restore") {
        setMessage("Restored the built-in model.");
      }
    } catch {
      setFailed(true);
      setMessage(action === "status" ? "Could not read the current version."
        : action === "update" ? "Could not verify or download the update. Your current model is still in use."
          : "Could not restore the built-in model. Try again.");
    } finally {
      setPending(undefined);
    }
  }

  return (
    <Disclosure className="border-b" onOpenChange={open => { if (open) void run("status"); }}>
      <DisclosureTrigger type="button" data-setting="intent-model" aria-label="Cove Intent"
        className="min-h-12 gap-2 py-3 text-[13px] font-semibold">
        Cove Intent
        <span className="ml-auto text-xs font-normal text-muted-foreground">
          {model ? (model.bundled ? "Built in" : "Downloaded") + " · Revision " + model.revision : "On device"}
        </span>
      </DisclosureTrigger>
      <DisclosureContent className="space-y-3 pb-4 text-xs leading-5 text-muted-foreground">
        <p>Matches messages to skills, installed apps and saved memories on this device.
          Checking for updates contacts GitHub and may download a model from Hugging Face. No chats or corrections are included.</p>
        <div className="flex flex-wrap gap-2">
          {model ? (
            <Button type="button" size="sm" variant="outline" disabled={!!pending} onClick={() => void run("update")}>
              {pending === "update" ? "Checking…" : "Check and update"}
            </Button>
          ) : (
            <Button type="button" size="sm" variant="outline" disabled={!!pending} onClick={() => void run("status")}>
              {pending ? "Reading version…" : "Retry"}
            </Button>
          )}
          {model && !model.bundled && (
            <Button type="button" size="sm" variant="ghost" disabled={!!pending} onClick={() => void run("restore")}>
              {pending === "restore" ? "Restoring…" : "Use built-in model"}
            </Button>
          )}
        </div>
        {message && <p role={failed ? "alert" : "status"} className={failed ? "text-destructive" : undefined}>{message}</p>}
      </DisclosureContent>
    </Disclosure>
  );
}
