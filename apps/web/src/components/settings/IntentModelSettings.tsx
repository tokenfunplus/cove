import { manageIntentModel, useIntentModel } from "@/api/hooks/useIntentModel";
import { Button } from "@/components/ui/button";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";

export function IntentModelControls({ compact = false }: { compact?: boolean }) {
  const { model, pending, failed, message } = useIntentModel();
  return (
    <div className="space-y-3 text-xs leading-5 text-muted-foreground">
      {!compact && <p>Match drafts to skills, installed apps and saved memories on this device.
        Installing or updating contacts GitHub and Hugging Face. No chats or corrections are included.</p>}
      <div className="flex flex-wrap gap-2">
        {!model ? (
          <Button type="button" size="sm" variant="outline" disabled={!!pending} onClick={() => void manageIntentModel("status")}>
            {pending ? "Checking installation…" : "Retry"}
          </Button>
        ) : model.installed && compact ? (
          <p className="font-medium text-primary">Installed · Revision {model.revision}</p>
        ) : model.installed ? (
          <>
            <Button type="button" size="sm" variant="outline" disabled={!!pending} onClick={() => void manageIntentModel("update")}>
              {pending === "update" ? "Checking…" : "Check and update"}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={!!pending} onClick={() => void manageIntentModel("remove")}>
              {pending === "remove" ? "Removing…" : "Uninstall"}
            </Button>
          </>
        ) : (
          <Button type="button" size="sm" disabled={!!pending} onClick={() => void manageIntentModel("install")}>
            {pending === "install" ? "Installing…" : "Install Cove Intent"}
          </Button>
        )}
      </div>
      {message && <p role={failed ? "alert" : "status"} className={failed ? "text-destructive" : undefined}>{message}</p>}
    </div>
  );
}

export function IntentModelSettings() {
  const { model } = useIntentModel();
  return (
    <Disclosure className="border-b">
      <DisclosureTrigger type="button" data-setting="intent-model" aria-label="Cove Intent"
        className="min-h-12 gap-2 py-3 text-[13px] font-semibold">
        Cove Intent
        <span className="ml-auto text-xs font-normal text-muted-foreground">
          {model?.installed ? "Installed · Revision " + model.revision : model ? "Not installed" : "Optional"}
        </span>
      </DisclosureTrigger>
      <DisclosureContent className="pb-4">
        <IntentModelControls />
      </DisclosureContent>
    </Disclosure>
  );
}
