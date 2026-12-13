// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { englishConversationCopy as copy } from "@/messages";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import { ModelPicker } from "./ModelPicker";
import { ModelSelector } from "./ModelSelector";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

test("shared model IDs announce each connection and the selected connection", async () => {
  const user = userEvent.setup();
  const { profile, models } = createWorkspaceFixture();
  const second = { ...profile, id: "provider-two", name: "Other Provider" };
  const catalog = { status: "ready" as const, models };
  const choose = vi.fn();
  const picker = (providerId: string) => (
    <ModelPicker
      ariaLabel="Model"
      label="Model & provider"
      providerId={providerId}
      models={models}
      copy={copy}
      value={profile.model_id}
      onValueChange={vi.fn()}
      connections={{
        profiles: [profile, second],
        catalogs: { [profile.id]: catalog, [second.id]: catalog },
        choose,
        otherTargets: [],
      }}
    />
  );
  const { rerender } = render(picker(profile.id));
  const input = screen.getByRole("combobox", {
    name: "Model",
    description: "Selected connection is Test Provider.",
  });
  await user.click(input);
  expect(screen.getByRole("option", { name: /Test Provider, model-one/ })).toBeTruthy();
  await user.click(screen.getByRole("option", { name: /Other Provider, model-one/ }));
  expect(choose).toHaveBeenCalledWith({ providerId: second.id, modelId: profile.model_id });
  rerender(picker(second.id));
  expect(screen.getByRole("combobox", {
    name: "Model",
    description: "Selected connection is Other Provider.",
  })).toBe(input);
});

test("a comparison chip can replace the second unavailable model before the first", async () => {
  const user = userEvent.setup();
  const { profile, models } = createWorkspaceFixture(2);
  const offline = { ...profile, id: "offline", name: "Offline" };
  const catalog = { status: "ready" as const, models };
  const change = vi.fn();
  render(
    <ModelSelector
      profiles={[profile, offline]}
      activeProviderId={profile.id}
      activeModelId={profile.model_id}
      activeModelSet={[
        { providerId: profile.id, modelId: profile.model_id },
        { providerId: profile.id, modelId: "retired" },
        { providerId: offline.id, modelId: "model-two" },
      ]}
      catalog={catalog}
      catalogs={{
        [profile.id]: catalog,
        [offline.id]: { status: "error", models: [] },
      }}
      onProviderChange={vi.fn()}
      onModelChange={vi.fn()}
      onTargetModelChange={change}
      onApplyModelSet={vi.fn()}
    />,
  );
  expect(screen.getByRole<HTMLInputElement>("combobox", { name: "Model" }).value).toBe("retired");
  await user.click(screen.getByRole("button", { name: /Model comparison/ }));
  await user.click(screen.getByRole("combobox", { name: "Model: Offline model-two" }));
  const duplicate = screen.getByRole("option", { name: /Test Provider, model-one/ });
  expect(duplicate.getAttribute("aria-disabled")).toBe("true");
  await user.click(screen.getByRole("option", { name: /Test Provider, model-two/ }));
  expect(change).toHaveBeenCalledExactlyOnceWith(2, "model-two", profile.id);
});
