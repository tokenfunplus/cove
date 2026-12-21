import { useQuery } from "@tanstack/react-query";
import { browserApps, type BrowserApp } from "@/api/browser-apps";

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
