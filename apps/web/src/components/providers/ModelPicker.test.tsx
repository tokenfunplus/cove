// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { englishConversationCopy as copy } from "@/messages";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import { ModelPicker } from "./ModelPicker";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

test("shared model IDs announce each connection and the selected connection", async () => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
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
