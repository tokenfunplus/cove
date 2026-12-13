import { useState } from "react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { Cloud, Laptop, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CoveMark } from "@/components/ui/CoveMark";
import { FrontSelect } from "@/components/ui/front-select";
import { LocalModelControl } from "@/components/settings/LocalModelControl";
import { useLocalModels } from "@/api/hooks/useLocalModels";
import { providerKeys } from "@/api/queryKeys";
import type { ModelCatalogState } from "@/components/providers/model-selection";
import {
  providerPresets,
  allowsNoAuthentication,
} from "@/lib/provider-presets";
import { localModelCatalog } from "@/lib/local-model-catalog";

export type ChatSetupActions = {
  connect: (preset: string) => void;
  localCatalog?: ModelCatalogState;
  useLocal: (modelId: string) => Promise<boolean | undefined>;
  manage: () => void;
};

const paths = [
  { id: "mac", name: "On this Mac", detail: "No API key", icon: Laptop },
  {
    id: "cloud",
    name: "Cloud provider",
    detail: "Use your API key",
    icon: Cloud,
  },
  {
    id: "server",
    name: "Local server",
    detail: "Ollama or LM Studio",
    icon: Server,
  },
] as const;

export function ChatSetup({
  actions,
  localOnly,
}: {
  actions: ChatSetupActions;
  localOnly?: boolean;
}) {
  const [path, choose] = useState<(typeof paths)[number]["id"]>("mac");
  const route = localOnly ? "mac" : path;
  return (
    <div
      className="mx-auto w-full max-w-2xl px-4 py-5 sm:py-8"
      data-workspace-empty="true"
    >
      <div className="mb-4 size-10">
        <CoveMark />
      </div>
      <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
        Choose where to run your first chat
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Cove saves history on this Mac. Your model receives the question and
        relevant context.
      </p>
      {!localOnly && (
        <div
          className="my-5 grid gap-2 sm:grid-cols-3"
          role="group"
          aria-label="Chat setup"
        >
          {paths.map(({ id, name, detail, icon: Icon }) => (
            <Button
              type="button"
              variant="outline"
              key={id}
              aria-pressed={route === id}
              className="h-auto justify-start gap-3 whitespace-normal rounded-xl px-4 py-3 text-left shadow-none aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-primary sm:flex-col sm:items-start sm:py-4"
              onClick={() => choose(id)}
            >
              <Icon aria-hidden="true" className="size-5" />
              <span className="grid gap-1">
                {name}
                <span className="text-xs font-normal text-muted-foreground">
                  {detail}
                </span>
              </span>
            </Button>
          ))}
        </div>
      )}
      <div className="mt-4 rounded-2xl border border-border bg-popover p-4 text-sm sm:p-5">
        {route === "mac" ? (
          <OfflineSetup actions={actions} />
        ) : (
          <>
            <h3 className="font-semibold">
              {route === "server"
                ? "Connect a running server"
                : "Connect your provider"}
            </h3>
            <p className="my-2 text-xs leading-relaxed text-muted-foreground">
              {route === "server"
                ? "Start the server and load a model first. The “Only on this Mac” setting requires a model managed by Cove."
                : "Your questions and selected context go to this provider. Test the connection, choose a model, then save."}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {providerPresets
                .filter(
                  (item) =>
                    allowsNoAuthentication(item.endpoint) ===
                    (route === "server"),
                )
                .map((item) => (
                  <Button
                    type="button"
                    variant="outline"
                    key={item.id}
                    onClick={() => actions.connect(item.id)}
                  >
                    {item.name}
                  </Button>
                ))}
              {route === "cloud" && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => actions.connect("nearai")}
                >
                  NearAI
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                onClick={() => actions.connect("openai_compatible")}
              >
                Custom connection
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function OfflineSetup({ actions }: { actions: ChatSetupActions }) {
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
  const model =
    models.find((item) => item.id === choice) ??
    models.find((item) => item.state === "installed" && item.runtime_ready) ??
    models.find((item) => item.state === "downloading") ??
    models.find((item) => item.id === "qwen-small-chat") ??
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
        Download once to chat offline.{" "}
        {localModelCatalog.find((item) => item.id === model.id)?.limitation ??
          "Experimental model. Check important answers."}
      </p>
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
