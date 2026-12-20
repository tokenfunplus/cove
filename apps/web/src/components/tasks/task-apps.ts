import { useQuery } from "@tanstack/react-query";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { fieldLimit, targets, type Destination } from "./fields";

// An app's name or description is enough to suggest opening its panel, never
// enough to grant it the reviewed expense fields. Check the installed action.
export function acceptsReceipt(app: BrowserApp) {
  if (!app.enabled) return false;
  const schema = app.manifest.actions?.find((a) => a.name === targets.receipt.action)?.inputSchema;
  if (!schema || schema.type !== "object" || !schema.properties) return false;
  const required = targets.receipt.required;
  return (
    (schema.required ?? []).every((key) => required.includes(key)) &&
    [...required, "category", "notes"].every((key) => {
      const field = schema.properties[key];
      return (
        field?.type === "string" &&
        !field.enum &&
        (field.minLength ?? 0) <= (required.includes(key) ? 1 : 0) &&
        (field.maxLength ?? Infinity) >= fieldLimit("receipt", key)
      );
    })
  );
}

export function matching(apps: BrowserApp[], step: Destination) {
  if (step === "receipt") return apps.filter(acceptsReceipt);
  const t = targets[step];
  return apps.filter((a) => a.manifest.publisher === t.publisher && a.manifest.app === t.app);
}

export function readyCopies(apps: BrowserApp[], step: Destination) {
  return matching(apps, step).filter(
    (a) => a.enabled && a.manifest.actions?.some((action) => action.name === targets[step].action),
  );
}

export function copyLabel(app: BrowserApp, copies: BrowserApp[]) {
  return copies.some((other) => other.id !== app.id && other.name === app.name)
    ? app.name + " · " + app.manifest.publisher + " · " + app.id.slice(-6)
    : app.name;
}

export function useInstalled(enabled = true) {
  const { data, isError, refetch } = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    enabled,
    staleTime: 500,
    retry: false,
  });
  return {
    apps: data?.enabled && !isError ? data.apps : undefined,
    problem: isError
      ? "Could not check installed copies."
      : data && !data.enabled
        ? "Mini Apps are disabled."
        : "",
    reload: () => void refetch(),
  };
}
