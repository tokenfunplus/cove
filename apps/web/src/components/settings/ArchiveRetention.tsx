import { useConfirmation } from "@/components/ui/use-confirmation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { request } from "@/api/client";
import { conversationKeys, generationKeys } from "@/api/queryKeys";
import { removeHighlights } from "@/lib/chat/answer-highlights";
import { FrontSelect } from "@/components/ui/front-select";
import { Button } from "@/components/ui/button";

const preference = "cove.archive.days";
function initialDays() {
  try {
    const days = Number(localStorage.getItem(preference));
    if ([30, 90, 365].includes(days)) return days;
  } catch { /* Storage is optional. */ }
  return 90;
}

type Plan = { ids: string[]; projects: number; documents: number; revision: string };

export function ArchiveRetention({ keep, disabled }: { keep?: string; disabled: boolean }) {
  const { ask, dialog } = useConfirmation();
  const cache = useQueryClient();
  const [days, setDays] = useState(initialDays);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  async function review() {
    const submit = (revision?: string) => request<Plan>("/api/privacy/archives", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ days, keep, revision }),
    });
    setBusy(true);
    try {
      const plan = await submit();
      const count = plan.ids.length;
      const retained = `Keeping ${plan.projects} projects and ${plan.documents} library documents.`;
      setStatus(`${count} eligible. ${retained}`);
      if (!count || !(await ask({
        title: "Delete archived chats?",
        confirmLabel: "Delete chats",
        destructive: true,
        description: `Permanently delete ${count} archived chats older than ${days} days, including their attachments and generation snapshots? ${retained}`,
      }))) return;
      const { ids } = await submit(plan.revision);
      setStatus(`Deleted ${ids.length} archived chats. ${retained}`);
      await removeHighlights(ids);
      for (const id of ids) {
        cache.removeQueries({ queryKey: conversationKeys.detail(id) });
        cache.removeQueries({ queryKey: conversationKeys.contextChange(id) });
      }
      cache.removeQueries({ queryKey: generationKeys.all });
      cache.removeQueries({ queryKey: ["interactive-card"] });
      await cache.invalidateQueries({ queryKey: conversationKeys.lists });
    } catch {
      setStatus("Refresh the archive and review again after active work finishes.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {dialog}
      <fieldset className="mb-4 space-y-2 text-sm" disabled={disabled || busy}>
        <legend className="font-medium">Archive retention</legend>
        <p>Review up to 200 old chats at a time. Pinned, current and project chats stay. Cleanup only runs after confirmation.</p>
        <FrontSelect label="Keep archived chats for" ariaLabel="Archive retention period" value={String(days)}
          disabled={disabled || busy}
          options={[30, 90, 365].map(n => ({ value: String(n), label: n + " days" }))}
          onValueChange={value => {
            setDays(Number(value));
            setStatus("");
            try { localStorage.setItem(preference, value); } catch { /* Session only. */ }
          }} />
        <Button type="button" size="sm" variant="outline" onClick={review}>{busy ? "Checking…" : "Review cleanup"}</Button>
        <p role="status">{status}</p>
        <p className="text-muted-foreground">Manage project sources in Projects and app copies in Apps. Exports, backups and provider records must be removed separately.</p>
      </fieldset>
    </>
  );
}
