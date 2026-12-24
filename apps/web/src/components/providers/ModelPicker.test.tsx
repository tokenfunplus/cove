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

test("favorite buttons stay outside the listbox and never change the destination", async () => {
  const user = userEvent.setup();
  const { profile, models } = createWorkspaceFixture(2);
  const other = { ...profile, id: "alternate", name: "Other Provider" };
  const catalog = { status: "ready" as const, models };
  const choose = vi.fn();
  render(<ModelPicker
    ariaLabel="Model" label="Model & provider" providerId={profile.id}
    models={models} copy={copy} value={profile.model_id} onValueChange={vi.fn()}
    connections={{
      profiles: [profile, other],
      catalogs: { [profile.id]: catalog, [other.id]: catalog },
      choose, otherTargets: [],
    }}
  />);
  const combo = screen.getByRole("combobox", { name: "Model" });
  await user.click(combo);
  const list = screen.getByRole("listbox");
  expect(combo.getAttribute("aria-controls")).toBe(list.id);
  const favorite = screen.getByRole("button", { name: "Favorite model-two on Other Provider" });
  expect(list.contains(favorite)).toBe(false);
  await user.click(favorite);
  expect(screen.getAllByRole("option")[0]).toBe(screen.getByRole("option", { name: /Other Provider, model-two/ }));
  expect(screen.getAllByText("Connected Providers")).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Favorites" }));
  expect(screen.getAllByRole("option")).toHaveLength(1);
  expect(screen.getByRole("option", { name: /Other Provider, model-two/ })).toBeTruthy();
  expect((combo as HTMLInputElement).value).toBe(profile.model_id);
  await user.click(screen.getByRole("button", { name: "Favorite model-two on Other Provider" }));
  expect(screen.queryByRole("option")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Close model picker" }));
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(choose).not.toHaveBeenCalled();
});

test("removing the focused favorite keeps Escape available without selecting a model", async () => {
  const user = userEvent.setup();
  const { profile, models } = createWorkspaceFixture(2);
  const change = vi.fn();
  render(<ModelPicker ariaLabel="Model" label="Model" providerId={profile.id}
    models={models} copy={copy} value={profile.model_id} onValueChange={change} />);
  const combo = screen.getByRole("combobox");
  await user.click(combo);
  await user.click(screen.getByRole("button", { name: "Favorite model-two" }));
  await user.click(screen.getByRole("button", { name: "Favorites" }));
  const star = screen.getByRole("button", { name: "Favorite model-two" });
  star.focus();
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("option")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(document.activeElement).toBe(combo);
  expect(change).not.toHaveBeenCalled();
});

test("panel keyboard dismissal returns to the form without reopening or committing a result", async () => {
  const user = userEvent.setup();
  const { profile, models } = createWorkspaceFixture(2);
  const change = vi.fn();
  render(<ModelPicker ariaLabel="Model" label="Model" providerId={profile.id}
    models={models} copy={copy} value={profile.model_id} onValueChange={change} />);
  const combo = screen.getByRole("combobox");
  await user.click(combo);
  await user.keyboard("{F6}two{Escape}");
  expect(document.activeElement).toBe(combo);
  await user.tab();
  expect(screen.queryByRole("listbox")).toBeNull();

  await user.click(combo);
  await user.keyboard("{F6}two");
  const last = screen.getByRole("button", { name: "Favorite model-two" });
  last.focus();
  await user.tab();
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add model to favorites" }));
  expect(change).not.toHaveBeenCalled();
});

test("panel search can select by keyboard and does not submit an enclosing form", async () => {
  const user = userEvent.setup();
  const { profile, models } = createWorkspaceFixture(2);
  const change = vi.fn();
  const submit = vi.fn(e => e.preventDefault());
  render(<form onSubmit={submit}>
    <ModelPicker ariaLabel="Model" label="Model" providerId={profile.id} models={models}
      copy={copy} value={profile.model_id} onValueChange={change} />
  </form>);
  const combo = screen.getByRole<HTMLInputElement>("combobox", { name: "Model" });
  await user.click(combo);
  await user.type(screen.getByRole("searchbox"), "two");
  expect(screen.getAllByRole("option")).toHaveLength(1);
  expect(combo.value).toBe("two");
  await user.keyboard("{Enter}");
  expect(change).toHaveBeenCalledExactlyOnceWith("model-two");
  expect(screen.queryByRole("listbox")).toBeNull();
  await user.click(combo);
  expect(screen.getAllByRole("option")).toHaveLength(2);
  await user.keyboard("{Escape}");
  expect(change).toHaveBeenCalledTimes(1);
  expect(submit).not.toHaveBeenCalled();
});

test("clicking a result from the panel search commits once and leaves the picker closed", async () => {
  const user = userEvent.setup();
  const { profile, models } = createWorkspaceFixture(2);
  const change = vi.fn();
  render(<ModelPicker ariaLabel="Model" label="Model" providerId={profile.id} models={models}
    copy={copy} value={profile.model_id} onValueChange={change} />);
  await user.click(screen.getByRole("combobox", { name: "Model" }));
  await user.type(screen.getByRole("searchbox"), "two");
  await user.click(screen.getByRole("option"));
  expect(change).toHaveBeenCalledExactlyOnceWith("model-two");
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("the panel filter shortcut preserves keyboard focus and never changes the selected model", async () => {
  const user = userEvent.setup();
  const { profile, models } = createWorkspaceFixture(2);
  const change = vi.fn();
  render(<ModelPicker ariaLabel="Model" label="Model" providerId={profile.id} models={models}
    copy={copy} value={profile.model_id} onValueChange={change} />);
  const combo = screen.getByRole<HTMLInputElement>("combobox", { name: "Model" });
  await user.click(combo);
  await user.keyboard("{F6}");
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  await user.keyboard("two");
  await user.click(screen.getByRole("button", { name: "More model filters" }));
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(await screen.findByRole("dialog", { name: "Model filters" })).toBeTruthy();
  expect(combo.value).toBe(profile.model_id);
  expect(change).not.toHaveBeenCalled();
});

test("Compare models opens the existing target controls without applying new recipients", async () => {
  const user = userEvent.setup();
  const { profile, models } = createWorkspaceFixture(2);
  const change = vi.fn();
  const catalog = { status: "ready" as const, models };
  render(<ModelSelector
    profiles={[profile]} activeProviderId={profile.id} activeModelId={profile.model_id}
    catalog={catalog} catalogs={{ [profile.id]: catalog }}
    onProviderChange={change} onModelChange={change} onApplyModelSet={change}
  />);
  await user.click(screen.getByRole("combobox", { name: "Model" }));
  await user.click(screen.getByRole("button", { name: "Compare models" }));
  expect(screen.getByRole("button", { name: /Model comparison/ }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(change).not.toHaveBeenCalled();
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

test("Recent orders matching IDs across providers by selection time, including favorites", async () => {
  const user = userEvent.setup();
  const { profile, models } = createWorkspaceFixture(2);
  const other = { ...profile, id: "second", name: "Other Provider" };
  const catalog = { status: "ready" as const, models };
  const choose = vi.fn();
  render(<ModelPicker
    ariaLabel="Model" label="Model & provider" providerId={profile.id}
    models={models} copy={copy} value={profile.model_id} onValueChange={vi.fn()}
    connections={{
      profiles: [profile, other],
      catalogs: { [profile.id]: catalog, [other.id]: catalog },
      choose, otherTargets: [],
    }}
  />);
  const combo = screen.getByRole("combobox");
  await user.click(combo);
  await user.click(screen.getByRole("button", { name: "Favorite model-two on Test Provider" }));
  await user.click(screen.getByRole("option", { name: /Test Provider, model-two/ }));
  await user.click(combo);
  await user.click(screen.getByRole("option", { name: /Other Provider, model-two/ }));
  await user.click(combo);
  await user.click(screen.getByRole("button", { name: "Recent" }));
  const rows = screen.getAllByRole("option");
  expect(rows[0]).toBe(screen.getByRole("option", { name: /Other Provider, model-two/ }));
  expect(rows[1]).toBe(screen.getByRole("option", { name: /Test Provider, model-two/ }));
  expect(choose).toHaveBeenCalledTimes(2);
});
