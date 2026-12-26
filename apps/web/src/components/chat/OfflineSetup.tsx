import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { FrontSelect } from "@/components/ui/front-select";
import { LocalModelControl } from "@/components/settings/LocalModelControl";
import { useLocalModels } from "@/api/hooks/useLocalModels";
import { providerKeys } from "@/api/queryKeys";
import { localModelCatalog } from "@/lib/local-model-catalog";
import type { ChatSetupActions } from "./ChatSetup";

export function OfflineSetup({ actions }: { actions: ChatSetupActions }) {
  const catalog = useLocalModels();
  const cache = useQueryClient();
  const providerKey = actions.localCatalog
    ? providerKeys.catalog("cove-local")
    : providerKeys.list;
  const refreshing = useIsFetching({ queryKey: providerKey, exact: true }) > 0;
  const [choice, setChoice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const models = catalog.data?.filter((item) => item.role === "chat") ?? [];
  const ready = models.filter(item => item.runtime_ready);
  const recommended = ready.find(item => item.suggested_writer);
  const tasks = [
    { label: "Everyday writing", model: recommended ?? ready.find(item => item.id === "qwen25-1-5b-chat") },
    { label: "Small download", model: ready.find(item => item.id === "qwen-small-chat") },
    { label: "Code", model: ready.find(item => item.id === "qwen25-coder-1-5b-chat") },
    { label: "Read an image", model: ready.find(item => item.projector && item.state === "installed") ?? ready.find(item => item.projector) },
  ];
  const model =
    models.find((item) => item.id === choice) ??
    models.find((item) => item.state === "installed" && item.runtime_ready) ??
    models.find((item) => item.state === "downloading") ??
    recommended ??
    ready.find((item) => item.id === "qwen-small-chat") ?? ready[0] ??
    models[0];
  if (catalog.isPending) return <p role="status">Checking local models…</p>;
  if (!model || catalog.isError)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span role="status">Local model details are unavailable.</span>
        <Button variant="outline" onClick={() => void catalog.refetch()}>
          Try again
        </Button>
        <Button variant="ghost" onClick={actions.manage}>
          On this Mac settings
        </Button>
      </div>
    );
  // Installation finishes before the workspace discovers the local provider
  // and publishes its updated catalog. Only a listed model can be selected.
  const listed =
    actions.localCatalog?.status === "ready" &&
    actions.localCatalog.models.includes(model.id);
  const syncing = refreshing || actions.localCatalog?.status === "loading";
  async function useModel(id: string) {
    setBusy(true);
    try {
      setFailed(!(await actions.useLocal(id)));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {tasks.some(t => t.model) && <div role="group" aria-label="Choose a task" className="mb-3 flex flex-wrap gap-1.5">
        {tasks.map(t => t.model && <Button key={t.label} size="xs" variant="outline" type="button"
          className="rounded-full px-3 aria-pressed:border-primary/40 aria-pressed:bg-accent aria-pressed:text-primary"
          aria-pressed={t.model.id === model.id} disabled={busy}
          onClick={() => { setChoice(t.model?.id); setFailed(false); }}>
          {t.label}
        </Button>)}
      </div>}
      <FrontSelect
        label="Offline chat model"
        value={model.id}
        disabled={busy}
        options={models.map((item) => ({
          value: item.id,
          label:
            item.name +
            (item.state === "installed"
              ? " · Installed"
              : " · " + (item.bytes / 1e6).toFixed(1) + " MB"),
        }))}
        onValueChange={(id) => {
          setChoice(id);
          setFailed(false);
        }}
      />
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        {model.suggested_writer && <span className="font-medium text-primary">Suggested for this Mac’s memory tier. </span>}
        {localModelCatalog.find(item => item.id === model.id)?.example ?? "Download once to chat offline."}{" "}
        {localModelCatalog.find((item) => item.id === model.id)?.limitation ??
          "Experimental model. Check important answers."}
      </p>
      {models.filter(m => m.state === "downloading" && m.id !== model.id).map(download => (
        <div key={download.id} className="mt-3 rounded-xl border p-3">
          <p className="text-xs font-medium">{download.name}</p>
          <LocalModelControl id={download.id} compact />
        </div>
      ))}
      <LocalModelControl
        key={model.id}
        compact
        id={model.id}
        useDisabled={busy || !listed || syncing}
        onUse={() => void useModel(model.id)}
      />
      {model.state === "installed" &&
        model.runtime_ready &&
        (syncing || !listed) &&
        (syncing ? (
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            Checking the local model catalog…
          </p>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span role="status">
              Cove could not confirm this model in the local catalog.
            </span>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void cache.invalidateQueries({
                  queryKey: providerKey,
                  exact: true,
                })
              }
            >
              Refresh local models
            </Button>
          </div>
        ))}
      {failed && listed && !syncing && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          Could not save your model selection. Try again.
        </p>
      )}
    </>
  );
}
