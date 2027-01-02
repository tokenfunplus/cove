// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import * as api from "@/api";
import { useModelSelection } from "./use-model-selection";
import { useProviderActions } from "./use-provider-actions";
import type { ActiveModelSet } from "@/components/providers/model-selection";
import { useWorkspaceState } from "@/hooks/workspace/use-workspace-state";
import { providerKeys, settingsKey } from "@/api/queryKeys";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import { englishConversationCopy } from "@/messages";
import type { WorkspaceSettings } from "@cove/api-contract";

vi.mock("@/api", async original => ({
  ...(await original<typeof api>()),
  getProviderProfiles: vi.fn(),
  deleteProviderProfile: vi.fn(),
  deleteProviderKey: vi.fn(),
  getConversations: vi.fn(),
  getSession: vi.fn(),
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
}));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

test.each(["success", "failure"] as const)("a delayed preset %s cannot overwrite a newer provider selection", async outcome => {
  const fixture = createWorkspaceFixture();
  const other = { ...fixture.profile, id: "other-provider" };
  const cache = new QueryClient();
  let resolve!: (value: WorkspaceSettings) => void;
  let reject!: (error: Error) => void;
  vi.mocked(api.updateSettings).mockImplementation(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
  const feedback = vi.fn();
  const { result, unmount } = renderHook(() => {
    const [activeModelSet, setActiveModelSet] = useState<ActiveModelSet>([{ providerId: fixture.profile.id, modelId: "model-one" }]);
    return { activeModelSet, ...useModelSelection({
      isSending: false, activeModelSet, setActiveModelSet,
      settings: fixture.settings, setSettings: vi.fn(), setFeedback: feedback,
      providerProfiles: [fixture.profile, other],
      catalogs: { [fixture.profile.id]: { status: "ready", models: fixture.models } },
      copy: englishConversationCopy,
    }) };
  }, { wrapper: ({ children }) => <QueryClientProvider client={cache}>{children}</QueryClientProvider> });
  let applying!: Promise<unknown>;
  act(() => { applying = result.current.handleApplyModelSet([{ providerId: fixture.profile.id, modelId: "model-one" }]); });
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledOnce());
  act(() => result.current.handleProviderChange(other.id));
  await act(async () => {
    if (outcome === "success") resolve(fixture.settings);
    else reject(new Error("Synthetic stale selection failure"));
    await applying;
  });
  expect(result.current.activeModelSet).toEqual([{ providerId: other.id, modelId: "" }]);
  expect(feedback).not.toHaveBeenCalledWith(expect.any(String));
  unmount();
  cache.clear();
});

test.each(["superseded", "uncontested"] as const)(
  "Quick Panel handles a %s model selection save through the settings cache",
  async (outcome) => {
    const fixture = createWorkspaceFixture(2);
    const other = { ...fixture.profile, id: "other-provider" };
    const initialSettings = {
      ...fixture.settings,
      active_model_set: [fixture.settings.active_model_set[0]!],
    };
    const savedSettings = {
      ...fixture.settings,
      active_model_set: [fixture.settings.active_model_set[1]!],
    };
    const initialSelection = [{ providerId: fixture.profile.id, modelId: "model-one" }];
    const savedSelection = [{ providerId: fixture.profile.id, modelId: "model-two" }];
    const cache = new QueryClient();
    let resolveSave!: (settings: WorkspaceSettings) => void;
    const pendingSave = new Promise<WorkspaceSettings>((resolve) => { resolveSave = resolve; });
    vi.mocked(api.getSession).mockResolvedValue({ csrf_token: "synthetic-session" });
    vi.mocked(api.getSettings).mockResolvedValue(initialSettings);
    vi.mocked(api.getProviderProfiles).mockResolvedValue([fixture.profile, other]);
    vi.mocked(api.updateSettings).mockReturnValue(pendingSave);
    const { result, unmount } = renderHook(() => {
      const workspace = useWorkspaceState(false, true);
      const commands = useModelSelection({
        ...workspace,
        isSending: false,
        setFeedback: vi.fn(),
        catalogs: { [fixture.profile.id]: { status: "ready", models: fixture.models } },
        copy: englishConversationCopy,
      });
      return { ...workspace, ...commands };
    }, { wrapper: ({ children }) => <QueryClientProvider client={cache}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.activeModelSet).toEqual(initialSelection));

    let saving!: Promise<unknown>;
    act(() => { saving = result.current.handleApplyModelSet(savedSelection); });
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledOnce());
    if (outcome === "superseded") {
      act(() => result.current.handleProviderChange(other.id));
    }
    await act(async () => {
      resolveSave(savedSettings);
      await saving;
    });

    if (outcome === "superseded") {
      expect(cache.getQueryData(settingsKey)).toEqual(initialSettings);
      expect(result.current.activeModelSet).toEqual([{ providerId: other.id, modelId: "" }]);
    } else {
      expect(cache.getQueryData(settingsKey)).toEqual(savedSettings);
      expect(result.current.activeModelSet).toEqual(savedSelection);
      await act(async () => {
        await cache.invalidateQueries({ queryKey: settingsKey });
      });
      await waitFor(() => expect(result.current.activeModelSet).toEqual(initialSelection));
    }
    unmount();
    cache.clear();
  },
);

async function renderSelection(quickPanel: boolean, empty = false) {
  const { profile, settings } = createWorkspaceFixture();
  const other = { ...profile, id: "other-provider" };
  const initial = {
    ...settings, revision: "a".repeat(64),
    active_model_set: empty ? [] : settings.active_model_set,
  };
  const remote = {
    ...initial, revision: "b".repeat(64),
    active_model_set: [{ provider_id: profile.id, model_id: "model-two" }],
  };
  const cache = new QueryClient();
  vi.mocked(api.getSession).mockResolvedValue({ csrf_token: "synthetic-session" });
  vi.mocked(api.getSettings).mockResolvedValue(initial);
  vi.mocked(api.getProviderProfiles).mockResolvedValue([profile, other]);
  vi.mocked(api.getConversations).mockResolvedValue([]);
  const feedback = vi.fn();
  const { result, unmount } = renderHook(() => {
    const workspace = useWorkspaceState(false, quickPanel);
    const selection = useModelSelection({
      ...workspace,
      isSending: false,
      setFeedback: feedback,
      catalogs: {
        [profile.id]: { status: "ready", models: ["model-one", "model-two"] },
        [other.id]: { status: "ready", models: ["model-one"] },
      },
      copy: englishConversationCopy,
    });
    const actions = useProviderActions({ ...selection, setSettingsEntry: vi.fn() });
    return { ...workspace, ...selection, ...actions };
  }, { wrapper: ({ children }) => <QueryClientProvider client={cache}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current.settings).toEqual(initial));
  const refresh = async (next: WorkspaceSettings) => {
    vi.mocked(api.getSettings).mockResolvedValue(next);
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(result.current.settings).toEqual(next));
  };
  return { result, profile, other, initial, remote, feedback, refresh, cache, close: () => { unmount(); cache.clear(); } };
}

test.each([true, false])("focus refresh adopts saved models without discarding an unfinished picker (quick panel %s)", async quickPanel => {
  const { result, profile, other, initial, remote, feedback, refresh, close } = await renderSelection(quickPanel);
  await refresh(remote);
  await waitFor(() => expect(result.current.activeModelSet).toEqual([{ providerId: profile.id, modelId: "model-two" }]));
  act(() => result.current.handleProviderChange(other.id));
  await refresh(initial);
  const picker = [{ providerId: other.id, modelId: "" }];
  expect(result.current.activeModelSet).toEqual(picker);
  const conflict = new api.LocalServiceError({
    error: { code: "settings_changed", message: "Review the new selection.", request_id: "test", details: null },
  });
  vi.mocked(api.updateSettings).mockRejectedValueOnce(conflict);
  await act(async () => { await result.current.handleModelChange("model-one"); });
  expect(vi.mocked(api.updateSettings).mock.calls[0]?.[1]).toEqual(remote);
  expect(feedback).toHaveBeenLastCalledWith("Review the new selection.");
  expect(result.current.activeModelSet).toEqual(picker);
  close();
});

test("a delayed settings response cannot roll back a newer focus read", async () => {
  const { result, initial, remote, refresh, close } = await renderSelection(false);
  const first = { ...initial, system_prompt: "Saved", revision: "c".repeat(64) };
  const current = { ...remote, system_prompt: first.system_prompt };
  let complete!: (value: WorkspaceSettings) => void;
  vi.mocked(api.updateSettings).mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.handleSaveSettings({ ...initial, system_prompt: first.system_prompt }); });
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledOnce());
  await refresh(current);
  await act(async () => { complete(first); await pending; });
  expect(result.current.settings).toEqual(current);
  expect(api.updateSettings).toHaveBeenCalledOnce();
  close();
});

test("focus can adopt a provider added and selected in another window", async () => {
  const { result, initial, profile, refresh, close } = await renderSelection(true);
  const added = { ...profile, id: "new-provider", name: "New connection" };
  vi.mocked(api.getProviderProfiles).mockResolvedValue([profile, added]);
  await refresh({
    ...initial, revision: "b".repeat(64),
    active_model_set: [{ provider_id: added.id, model_id: added.model_id }],
  });
  await waitFor(() => expect(result.current.providerProfiles).toContainEqual(added));
  expect(result.current.activeModelSet[0]?.providerId).toBe(added.id);
  close();
});

test("a delayed settings write cannot cancel a newer in-flight focus refresh", async () => {
  const { result, initial, remote, close } = await renderSelection(false);
  const saved = { ...initial, system_prompt: "Saved", revision: "c".repeat(64) };
  const current = { ...remote, system_prompt: saved.system_prompt };
  let complete!: (value: WorkspaceSettings) => void;
  vi.mocked(api.updateSettings).mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.handleSaveSettings(saved); });
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledOnce());
  let finishRead!: (value: WorkspaceSettings) => void;
  vi.mocked(api.getSettings)
    .mockReturnValueOnce(new Promise(resolve => { finishRead = resolve; }))
    .mockResolvedValue(current);
  act(() => window.dispatchEvent(new Event("focus")));
  await waitFor(() => expect(api.getSettings).toHaveBeenCalledTimes(2));
  await act(async () => {
    complete(saved);
    await pending;
    finishRead(current);
  });
  await waitFor(() => expect(result.current.settings).toEqual(current));
  expect(api.updateSettings).toHaveBeenCalledOnce();
  close();
});

test("a failed follow-up read does not report a confirmed save as failed", async () => {
  const { result, initial, remote, refresh, close } = await renderSelection(false);
  const saved = { ...initial, system_prompt: "Saved", revision: "c".repeat(64) };
  let complete!: (value: WorkspaceSettings) => void;
  vi.mocked(api.updateSettings).mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.handleSaveSettings(saved); });
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledOnce());
  const newer = { ...remote, system_prompt: saved.system_prompt };
  await refresh(newer);
  vi.mocked(api.getSettings).mockRejectedValueOnce(new Error("Read unavailable"));
  await act(async () => { complete(saved); await pending; });
  expect(result.current.settings).toEqual(newer);
  expect(api.updateSettings).toHaveBeenCalledOnce();
  close();
});

test("an earlier focus read cannot restore a deleted Provider", async () => {
  const { result, profile, other, cache, close } = await renderSelection(false, true);
  let finishRead!: () => void;
  vi.mocked(api.getProviderProfiles).mockReturnValueOnce(new Promise(resolve => {
    finishRead = () => resolve([profile, other]);
  }));
  act(() => window.dispatchEvent(new Event("focus")));
  await waitFor(() => expect(api.getProviderProfiles).toHaveBeenCalledTimes(2));
  await act(async () => {
    await result.current.handleDeleteProvider(profile.id);
    finishRead();
  });
  expect(cache.getQueryData(providerKeys.list)).toEqual([other]);
  close();
});

test("deleting a Provider only removes persisted targets while another picker is open", async () => {
  const { result, profile, other, initial, close } = await renderSelection(false);
  vi.mocked(api.deleteProviderProfile).mockResolvedValueOnce(undefined);
  vi.mocked(api.updateSettings).mockImplementationOnce(async next => next);
  act(() => result.current.handleProviderChange(other.id));
  await act(async () => { await result.current.handleDeleteProvider(profile.id); });
  expect(api.updateSettings).toHaveBeenCalledWith({ ...initial, active_model_set: [] }, initial);
  expect(result.current.activeModelSet).toEqual([{ providerId: other.id, modelId: "" }]);
  close();
});

test("delayed Provider deletion respects a replacement selection made in another window", async () => {
  const { result, profile, other, remote, refresh, close } = await renderSelection(true);
  let complete!: () => void;
  vi.mocked(api.deleteProviderKey).mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.handleDeleteProviderKey(profile.id); });
  await waitFor(() => expect(api.deleteProviderKey).toHaveBeenCalledOnce());
  await refresh({ ...remote, active_model_set: [{ provider_id: other.id, model_id: other.model_id }] });
  await act(async () => { complete(); await pending; });
  expect(api.updateSettings).not.toHaveBeenCalled();
  expect(result.current.activeModelSet).toEqual([{ providerId: other.id, modelId: other.model_id }]);
  close();
});

test("finishing initial Provider setup cannot replace a newer draft selection", async () => {
  const { result, profile, other, initial, close } = await renderSelection(false, true);
  let complete!: (value: WorkspaceSettings) => void;
  vi.mocked(api.updateSettings).mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
  let pending!: Promise<boolean>;
  act(() => { pending = result.current.handleFinishProviderSetup(profile); });
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledOnce());
  act(() => result.current.handleProviderChange(other.id));
  await act(async () => {
    complete({ ...initial, active_model_set: [{ provider_id: profile.id, model_id: profile.model_id }] });
    await pending;
  });
  expect(result.current.activeModelSet).toEqual([{ providerId: other.id, modelId: "" }]);
  close();
});
