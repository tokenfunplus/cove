import { afterEach, expect, test, vi } from "vitest";
import { LocalServiceError, request } from "./client";
import { updateSettings } from "./settings";
import { defaultWorkspaceSettings } from "@/components/settings/settings-model";

vi.mock("./client", async original => ({
  ...await original<typeof import("./client")>(), request: vi.fn(),
}));
afterEach(() => vi.resetAllMocks());

const a = { ...defaultWorkspaceSettings, revision: "a".repeat(64), max_tokens: 40 };
const b = { ...a, revision: "b".repeat(64), active_model_set: [{provider_id:"test", model_id:"new"}] };
const conflict = new LocalServiceError({ error: { code: "settings_changed", message: "Changed", request_id: "test", details: null } });
const writes = () => vi.mocked(request).mock.calls.flatMap(([, init]) =>
  init?.body ? [JSON.parse(String(init.body))] : [],
);

test("appearance retries only a rejected patch when another window changed the model", async () => {
  vi.mocked(request).mockRejectedValueOnce(conflict).mockResolvedValueOnce(b)
    .mockResolvedValueOnce({ ...b, theme: "dark" });
  const saved = await updateSettings({ ...a, theme: "dark" }, a);
  expect(saved.active_model_set).toEqual(b.active_model_set);
  expect(writes()).toEqual([{ theme: "dark", revision: a.revision }, { theme: "dark", revision: b.revision }]);
});

test("a competing edit to the same field never retries", async () => {
  vi.mocked(request).mockRejectedValueOnce(conflict).mockResolvedValueOnce({ ...b, max_tokens: 90 });
  await expect(updateSettings({ ...a, max_tokens: null }, a)).rejects.toBe(conflict);
  expect(writes()).toEqual([{ max_tokens: null, revision: a.revision }]);
});

test("a draft started before the first read cannot overwrite a different saved value", async () => {
  vi.mocked(request).mockResolvedValueOnce(a);
  await expect(updateSettings({ ...defaultWorkspaceSettings, max_tokens: 80 }, defaultWorkspaceSettings))
    .rejects.toMatchObject({ envelope: { error: { code: "settings_changed" } } });
  expect(writes()).toEqual([]);
});
