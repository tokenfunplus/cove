import { LocalServiceError, request } from "@/api/client";
import type { WorkspaceSettings, WorkspaceSettingsPatch, WorkspaceSettingsSnapshot } from "@cove/api-contract";

export function getSettings(): Promise<WorkspaceSettings> {
  return request<WorkspaceSettingsSnapshot>("/api/settings");
}

const fields = [
  "theme", "locale", "system_prompt", "temperature", "top_p", "max_tokens",
  "active_model_set",
] as const satisfies readonly (keyof WorkspaceSettings)[];

function equal(a: WorkspaceSettings, b: WorkspaceSettings, key: typeof fields[number]) {
  if (key !== "active_model_set") return a[key] === b[key];
  return a.active_model_set.length === b.active_model_set.length &&
    a.active_model_set.every((target, i) => {
      const other = b.active_model_set[i];
      return target.provider_id === other?.provider_id && target.model_id === other.model_id;
    });
}

export function settingsChanged(error: unknown) {
  return error instanceof LocalServiceError && error.envelope.error.code === "settings_changed";
}

export async function updateSettings(
  next: WorkspaceSettings,
  base: WorkspaceSettings,
): Promise<WorkspaceSettings> {
  const changed = fields.filter((key) => !equal(base, next, key));
  if (!changed.length) return getSettings();
  const patch = Object.fromEntries(changed.map((key) => [key, next[key]]));
  const write = (revision: string) => request<WorkspaceSettingsSnapshot>("/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...patch, revision } satisfies WorkspaceSettingsPatch),
  });
  try {
    if (base.revision) return await write(base.revision);
    // An initial draft can precede the first successful settings read.
    const current = await getSettings();
    if (!current.revision || !changed.every(key => equal(current, base, key))) {
      throw new LocalServiceError({ error: { code: "settings_changed", message: "Review the latest settings.", details: null, request_id: "local" } });
    }
    return await write(current.revision);
  } catch (error) {
    // Rebase once, and only after a definite rejection of disjoint edits.
    if (!base.revision || !settingsChanged(error)) throw error;
    const current = await getSettings();
    if (changed.every(key => equal(current, next, key))) return current;
    if (!current.revision || !changed.every(key => equal(current, base, key))) throw error;
    return write(current.revision);
  }
}
