import { QualityStudy } from "../studio/QualityStudy";
import { useState } from "react";
import { Cloud, Laptop, Server, LayoutGrid, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import { WelcomeHeading } from "./ConversationWelcome";
import type { ModelCatalogState } from "@/components/providers/model-selection";
import {
  providerPresets,
  allowsNoAuthentication,
} from "@/lib/provider-presets";
import { lazyPanel } from "@/components/ui/lazy-panel";

const SampleChat = lazyPanel("sample chat", async () => (await import("./SampleChat")).SampleChat);

const OfflineSetup = lazyPanel(
  "offline models",
  async () => (await import("./OfflineSetup")).OfflineSetup,
);

export type ChatSetupActions = {
  connect: (preset: string) => void;
  localCatalog?: ModelCatalogState;
  useLocal: (modelId: string) => Promise<boolean | undefined>;
  manage: () => void;
};

const paths = [
  { id: "mac", name: "On this Mac", detail: "Work offline · No API key", icon: Laptop },
  {
    id: "cloud",
    name: "Cloud provider",
    detail: "Use your API key",
    icon: Cloud,
  },
  {
    id: "server",
    name: "Local server",
    detail: "Ollama, LM Studio or llama.cpp",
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
  const [preview, setPreview] = useState(false);
  const [path, choose] = useState<(typeof paths)[number]["id"]>("mac");
  const route = localOnly ? "mac" : path;
  return (
    <div
      className="m-auto w-full max-w-[780px] shrink-0 px-4 py-5 sm:px-[25px] sm:py-8"
      data-workspace-empty="true"
    >
      <WelcomeHeading title={localOnly ? "Choose a model for this Mac" : "Choose where to run your first chat"} />
      <p className="mt-4 text-sm text-muted-foreground">
        {localOnly
          ? "Only on this Mac is on. Install a Cove model to work offline with local history."
          : "Your private AI workspace for Mac. History stays here. Your chosen model receives your question and relevant context."}
      </p>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
        <Button type="button" variant="ghost" size="sm" className="text-primary" aria-expanded={preview}
          onClick={() => setPreview(!preview)}>
          <Play aria-hidden="true" />{preview ? "Close sample" : "Try Cove without a model"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => navigateWorkspace("/apps")}>
          <LayoutGrid aria-hidden="true" />Explore Mini Apps
        </Button>
      </div>
      {preview && <SampleChat />}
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
      <div className="mt-4"><QualityStudy setup /></div>
    </div>
  );
}
