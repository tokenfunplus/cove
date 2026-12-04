import { FrontSelect } from "@/components/ui/front-select";
import { Checkbox } from "@/components/ui/checkbox";
import { useSettings } from "@/api/hooks/useSettings";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  providerCatalogQueryOptions,
  useProviders,
} from "@/api/hooks/useProviders";
import { ErrorMessage } from "./presentation";
import { Button } from "@/components/ui/button";

export function useAppModelTarget(
  localRequired: boolean,
  allowVerified = false,
  cloudEnabled = false,
) {
  const profiles = useProviders();
  const settings = useSettings();
  const chat = settings.data?.active_model_set?.[0];
  const chatProfile = profiles.data?.find(profile => profile.id === chat?.provider_id);
  const [localOnly, setLocalOnly] = useState<boolean>();

  const [provider, setProvider] = useState<string>();
  const [model, setModel] = useState<string>();
  const policyLocal = localRequired || (localOnly ?? !(cloudEnabled && chatProfile && chatProfile.kind !== "local"));
  const choices = (profiles.data ?? []).filter(
    (p) =>
      p.configured &&
      (!policyLocal || p.kind === "local") &&
      (p.kind === "local" || cloudEnabled || loopbackEndpoint(p.endpoint)) &&
      (p.kind !== "nearai" || allowVerified),
  );
  const profile = choices.find((p) => p.id === (provider ?? chat?.provider_id));
  const catalog = useQuery(providerCatalogQueryOptions(profile?.id ?? ""));
  const selected = model ?? (profile && profile.id === chat?.provider_id ? chat.model_id : "");
  return {
    profiles,
    catalog,
    policyLocal,
    profile,
    model:
      !catalog.isError && catalog.data?.models.includes(selected) ? selected : "",
    setModel,
    setLocalOnly,
    setProvider,
    choices,
    localRequired,
    cloudEnabled,
  };
}

export function AppModelTarget({
  target,
}: {
  target: ReturnType<typeof useAppModelTarget>;
}) {
  const {
    policyLocal,
    profile,
    model,
    setModel,
    setLocalOnly,
    setProvider,
    choices,
    localRequired,
    profiles,
    catalog,
  } = target;
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={policyLocal}
          disabled={localRequired}
          onCheckedChange={(state) => {
            setLocalOnly(state === true);
            setProvider("");
            setModel("");
          }}
        />
        Only on this Mac
      </label>
      {!target.cloudEnabled && (
        <p className="text-sm text-muted-foreground">
          Cloud models are off for this app. Enable cloud access in its settings
          to use a remote destination.
        </p>
      )}
      <FrontSelect
        label="Model provider"
        value={profile?.id ?? ""}
        onValueChange={(next) => {
          setProvider(next);
          setModel("");
        }}
        options={[
          { value: "", label: "Select a provider" },
          ...choices.map(p => ({ value: p.id, label: `${p.name} · ${p.kind === "local" ? "Cove-managed local model" : p.runtime_location}` })),
        ]}
      />
      {profiles.isSuccess && choices.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Configure a compatible provider or install a local chat model in Cove
          settings.
        </p>
      )}
      {profile && (
        <FrontSelect
          label="Model"
          value={model}
          onValueChange={(next) => setModel(next)}
          options={[
            { value: "", label: "Select a model" },
            ...(catalog.data?.models ?? []).map(m => ({ value: m, label: m })),
          ]}
        />
      )}
      {profile && catalog.isError && (
        <div>
          <ErrorMessage error={catalog.error} />
          <Button
            type="button"
            variant="outline"
            disabled={catalog.isFetching}
            onClick={() => void catalog.refetch()}
          >
            Retry model list
          </Button>
        </div>
      )}
    </>
  );
}

export function loopbackEndpoint(endpoint: string) {
  try {
    const host = new URL(endpoint).hostname.toLowerCase().replace(/\.$/, "");
    return (
      host === "localhost" ||
      host === "[::1]" ||
      /^127(?:\.\d{1,3}){3}$/.test(host) ||
      /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(host)
    );
  } catch {
    return false;
  }
}
