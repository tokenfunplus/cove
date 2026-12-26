// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import * as api from "@/api";
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from "@tanstack/react-query";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { BrowserAppsPage } from "./BrowserAppsPage";
import { navigateWorkspace } from "@/lib/workspace-navigation";

vi.mock("@/api/hooks/useSession", () => ({
  useLocalSession: () => ({ status: "success" }),
}));
vi.mock("./BrowserAppFrame", () => ({
  BrowserAppFrame: ({ openChromeSetup }: { openChromeSetup?: () => void }) => <>
    <p>App interface</p>
    {openChromeSetup && <button onClick={openChromeSetup}>Set up Chrome</button>}
  </>,
}));
vi.mock("@/api/client", () => ({
  request: async (path: string) =>
    path.endsWith("/tasks") ? { tasks: [] } : [],
  fetchLocalService: vi.fn(),
}));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});
beforeEach(() => window.history.replaceState(null, "", "/apps"));

const escapedApp: BrowserApp = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Escaped App",
  releaseId: "release",
  generation: 1,
  revision: 1,
  enabled: true,
  grants: [],
  cloudEnabled: false,
  manifest: {
    format: "cove.browser-app/1",
    publisher: "test",
    app: "escaped",
    name: "Escaped App",
    version: "1.0.0",
    entry: "index.html",
    capabilities: [],
    icon: "icons/\u30ab\u30fc\u30c9%20.svg",
  },
};

test("A native package handoff opens the existing installation review", async () => {
  const id = "a".repeat(48);
  window.history.replaceState(null, "", "/apps?review=" + id);
  vi.spyOn(browserApps, "list").mockResolvedValue({ enabled: true, apps: [] });
  const review = vi.spyOn(browserApps, "importReview").mockResolvedValue({ id, manifest: escapedApp.manifest, matches: [] });
  const install = vi.spyOn(browserApps, "install");
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <BrowserAppsPage attach={vi.fn()} />
    </QueryClientProvider>,
  );
  await screen.findByRole("dialog", { name: "Install app" });
  expect(screen.queryByRole("checkbox", { name: "Allow all" })).toBeNull();
  expect(review).toHaveBeenCalledWith(id, expect.any(AbortSignal));
  expect(install).not.toHaveBeenCalled();
  expect(window.location.search).toBe("");
});

function reviewPermissions(capabilities: string[], matches: BrowserApp[] = []) {
  const id = "b".repeat(48);
  window.history.replaceState(null, "", "/apps?review=" + id);
  vi.spyOn(browserApps, "importReview").mockResolvedValue({
    id, manifest: { ...escapedApp.manifest, capabilities }, matches,
  });
  const install = vi.spyOn(browserApps, "install").mockReturnValue(new Promise(() => {}));
  renderLibrary(matches);
  return { id, install };
}

test("Allow all selects and clears the entire install review, including external AI", async () => {
  const capabilities = ["files.save", "ai.generate"];
  const { id, install } = reviewPermissions(capabilities);
  const all = await screen.findByRole("checkbox", { name: "Allow all" });
  const ai = screen.getByRole("checkbox", { name: /Use Cove's selected AI model/ });
  const cloud = { name: /Allow external AI/ };
  expect(all.getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByRole("checkbox", cloud)).toBeNull();
  fireEvent.click(all);
  expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(4);
  fireEvent.click(screen.getByRole("checkbox", cloud));
  expect(all.getAttribute("aria-checked")).toBe("mixed");
  fireEvent.click(all);
  fireEvent.click(ai);
  expect(screen.queryByRole("checkbox", cloud)).toBeNull();
  fireEvent.click(ai);
  expect(screen.getByRole("checkbox", cloud).getAttribute("aria-checked")).toBe("false");
  expect(all.getAttribute("aria-checked")).toBe("mixed");
  fireEvent.click(all);
  fireEvent.click(all);
  expect(screen.getAllByRole("checkbox", { checked: false })).toHaveLength(3);
  fireEvent.click(all);
  expect(install).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Install app" }));
  expect(install).toHaveBeenCalledExactlyOnceWith(id, "", escapedApp.name, capabilities, true);
});

test("Allow all keeps prior update grants until clicked and only submits declared permissions", async () => {
  const previous = ["chat.attach", "ai.generate"];
  const copy = {
    ...escapedApp, grants: previous, cloudEnabled: true,
    manifest: { ...escapedApp.manifest, version: "0.9.0", capabilities: previous },
  };
  const capabilities = ["files.save", "chat.attach"];
  const { id, install } = reviewPermissions(capabilities, [copy]);
  const all = await screen.findByRole("checkbox", { name: "Allow all" });
  expect(all.getAttribute("aria-checked")).toBe("mixed");
  expect(screen.getByRole("checkbox", { name: /Add reference text/ }).getAttribute("aria-checked")).toBe("true");
  expect(screen.queryByRole("checkbox", { name: /Allow external AI/ })).toBeNull();
  fireEvent.click(all);
  fireEvent.click(screen.getByRole("button", { name: "Back up & update" }));
  expect(install).toHaveBeenCalledExactlyOnceWith(id, copy.id, escapedApp.name, capabilities, false);
});

test("reopening the same version verifies the package without offering ineffective permission changes", async () => {
  const capabilities = ["chat.attach", "ai.generate"];
  const copy = {
    ...escapedApp, grants: ["ai.generate"], cloudEnabled: true,
    manifest: { ...escapedApp.manifest, capabilities },
  };
  const { id, install } = reviewPermissions(capabilities, [copy]);
  const dialog = within(await screen.findByRole("dialog", { name: "Open installed app" }));
  expect(dialog.getByText(/App settings/)).toBeTruthy();
  expect(dialog.queryByRole("checkbox")).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "Open app" }));
  expect(install).toHaveBeenCalledExactlyOnceWith(id, copy.id, escapedApp.name, copy.grants, true);
});

test("closing a native launch during review loading releases the slot and ignores a late response", async () => {
  const id = "c".repeat(48);
  window.history.replaceState(null, "", "/apps?review=" + id);
  const discard = vi.spyOn(browserApps, "discardReview").mockResolvedValue();
  const incoming = { id, manifest: escapedApp.manifest, matches: [] };
  let finish!: (value: typeof incoming) => void;
  const review = vi.spyOn(browserApps, "importReview").mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const view = renderLibrary([], true);
  expect(review).toHaveBeenCalledTimes(2);
  expect(discard).not.toHaveBeenCalled();

  fireEvent(window, new PageTransitionEvent("pagehide"));
  expect(discard).toHaveBeenCalledExactlyOnceWith(id);
  expect(review.mock.calls.at(-1)?.[1].aborted).toBe(true);
  await act(async () => finish(incoming));
  expect(screen.queryByRole("dialog", { name: "Install app" })).toBeNull();
  view.unmount();
  expect(discard).toHaveBeenCalledTimes(1);
});

test("a cached native launch keeps its pending review and closing never discards a submitted install", async () => {
  const id = "d".repeat(48);
  window.history.replaceState(null, "", "/apps?review=" + id);
  const discard = vi.spyOn(browserApps, "discardReview").mockResolvedValue();
  vi.spyOn(browserApps, "importReview").mockResolvedValue({ id, manifest: escapedApp.manifest, matches: [] });
  const install = vi.spyOn(browserApps, "install").mockReturnValue(new Promise(() => {}));
  renderLibrary([]);
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  fireEvent.click(await screen.findByRole("button", { name: "Install app" }));
  expect(install).toHaveBeenCalledTimes(1);
  fireEvent(window, new PageTransitionEvent("pagehide"));
  expect(discard).not.toHaveBeenCalled();
});

test("Leaving a pending package review releases the installed app settings", async () => {
  const discard = vi.spyOn(browserApps, "discardReview").mockResolvedValue();
  const id = "b".repeat(48);
  window.history.replaceState(null, "", "/apps?review=" + id);
  vi.spyOn(browserApps, "list").mockResolvedValue({ enabled: true, apps: [escapedApp] });
  const incoming = { id, manifest: escapedApp.manifest, matches: [] };
  let finishReview!: (value: typeof incoming) => void;
  const review = vi.spyOn(browserApps, "importReview").mockImplementation(() => new Promise(resolve => { finishReview = resolve; }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <BrowserAppsPage attach={vi.fn()} />
    </QueryClientProvider>,
  );

  fireEvent.click(await screen.findByRole("link", { name: escapedApp.name }));
  fireEvent.click(screen.getByRole("button", { name: "App settings" }));
  expect(review.mock.calls[0][1]?.aborted).toBe(true);
  expect(discard).toHaveBeenCalledWith(id);
  expect(screen.getByRole("button", { name: "Save settings" })).toHaveProperty("disabled", false);
  await act(async () => finishReview(incoming));
  expect(screen.queryByRole("dialog", { name: "Install app" })).toBeNull();
});

test("The library searches publishers within the pinned view and recovers from empty results", async () => {
  const other = { ...escapedApp, id: "22222222-2222-4222-8222-222222222222", name: "Ledger" };
  vi.spyOn(browserApps, "list").mockResolvedValue({ enabled: true, apps: [escapedApp, other] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <BrowserAppsPage attach={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Options for Ledger" }));
  fireEvent.click(await screen.findByRole("button", { name: "Pin Ledger" }));
  fireEvent.click(screen.getByRole("button", { name: "Pinned 1" }));
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "  TEST  " } });
  expect(screen.getByRole("heading", { name: "Ledger" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Escaped App" })).toBeNull();
  fireEvent.change(search, { target: { value: "missing" } });
  expect(screen.getByRole("status").textContent).toBe("No matching apps");
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  fireEvent.click(screen.getByRole("button", { name: "Options for Ledger" }));
  fireEvent.click(await screen.findByRole("button", { name: "Unpin Ledger" }));
  expect(screen.getByRole("status").textContent).toBe("No pinned apps yet");
  fireEvent.click(screen.getByRole("button", { name: "Show all apps" }));
  expect(screen.getByRole("heading", { name: "Escaped App" })).toBeTruthy();
});

test("App icon preserves literal percent signs and Unicode path segments", async () => {
  const app = escapedApp;
  vi.spyOn(browserApps, "list").mockResolvedValue({
    enabled: true,
    apps: [app],
  });
  const view = render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false, gcTime: 0 } },
        })
      }
    >
      <BrowserAppsPage attach={vi.fn()} />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "Escaped App" });
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe(
    "/browser-app-assets/release/icons/%E3%82%AB%E3%83%BC%E3%83%89%2520.svg",
  );
});

test.each([
  { operation: "install", leave: true },
  { operation: "install", leave: false },
  { operation: "settings", leave: true },
  { operation: "settings", leave: false },
])(
  "$operation completion respects its originating page (leave=$leave)",
  async ({ operation, leave }) => {
    const app: BrowserApp = {
      id: "11111111-1111-4111-8111-111111111111",
      releaseId: "release",
      generation: 1,
      revision: 1,
      name: "Notes",
      enabled: false,
      grants: [],
      cloudEnabled: false,
      manifest: {
        format: "cove.browser-app/1",
        publisher: "test",
        app: "notes",
        name: "Notes",
        version: "1.0.0",
        entry: "index.html",
        capabilities: [],
      },
    };
    const other = {
      ...app,
      id: "22222222-2222-4222-8222-222222222222",
      name: "Other App",
    };
    vi.spyOn(browserApps, "list").mockResolvedValue({
      enabled: true,
      apps: [app, other],
    });
    let finish!: (app: BrowserApp) => void;
    const pending = new Promise<BrowserApp>((resolve) => {
      finish = resolve;
    });
    const discard = vi.spyOn(browserApps, "discardReview").mockResolvedValue();
    vi.spyOn(browserApps, "install").mockReturnValue(pending);
    vi.spyOn(browserApps, "configure").mockReturnValue(pending);
    vi.spyOn(browserApps, "preview").mockResolvedValue({
      id: "preview",
      manifest: app.manifest,
      matches: [],
    });
    if (operation === "settings")
      window.history.replaceState(null, "", "/apps/" + app.id);
    const view = render(
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false, gcTime: 0 } },
          })
        }
      >
        <BrowserAppsPage attach={vi.fn()} />
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: "Notes" });
    if (operation === "install") {
      fireEvent.change(view.container.querySelector('input[type="file"]')!, {
        target: { files: [new File(["test"], "notes.coveapp")] },
      });
      fireEvent.click(
        await screen.findByRole("button", { name: "Install app" }),
      );
      if (leave) {
        act(() => navigateWorkspace("/"));
        view.unmount();
      }
    } else {
      fireEvent.click(screen.getByRole("button", { name: "App settings" }));
      fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
      if (leave) act(() => navigateWorkspace("/apps/" + other.id));
    }
    const destination = window.location.pathname;
    await act(async () => {
      finish(app);
      await pending;
    });
    expect(discard).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe(
      leave ? destination : "/apps/" + app.id,
    );
    if (!leave)
      expect(
        screen.queryByRole("button", { name: "Save settings" }),
      ).toBeNull();
  },
);

const ledger = { ...escapedApp, id: "22222222-2222-4222-8222-222222222222", name: "Ledger" };

function renderLibrary(apps = [escapedApp, ledger], reactStrictMode = false) {
  vi.spyOn(browserApps, "list").mockResolvedValue({ enabled: true, apps });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <BrowserAppsPage attach={vi.fn()} />
    </QueryClientProvider>,
    { reactStrictMode },
  );
}

async function cardAction(action: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Options for Ledger" }));
  fireEvent.click(await screen.findByRole("button", { name: action }));
}

test("List view keeps app groups, search counts and shortcuts across visits", async () => {
  localStorage.setItem("cove.app-library.v1", JSON.stringify({
    groups: ["Finance"], membership: { [ledger.id]: "Finance" }, automatic: false,
  }));
  const first = renderLibrary();
  fireEvent.click(await screen.findByRole("button", { name: "List view" }));
  fireEvent.click(screen.getByRole("button", { name: "Keep Ledger pinned" }));
  first.unmount();
  renderLibrary();
  expect((await screen.findByRole("button", { name: "List view" })).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "Keep Ledger pinned" }).getAttribute("aria-pressed")).toBe("true");
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "FINANCE" } });
  expect(screen.getByRole("button", { name: "All apps 1" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: escapedApp.name })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Recent 0" }));
  fireEvent.click(screen.getByRole("button", { name: "Show all apps" }));
  expect(input).toHaveProperty("value", "FINANCE");
  fireEvent.keyDown(input, { key: "Escape" });
  expect(input).toHaveProperty("value", "");
  expect(document.activeElement).toBe(input);
  expect(screen.getByRole("link", { name: escapedApp.name })).toBeTruthy();
  expect(JSON.parse(localStorage.getItem("cove.app-library.v1")!)).toMatchObject({ automatic: false, display: "list" });
});

test("Recent, slash, arrows and Enter open the selected app and keep native actions available", async () => {
  localStorage.setItem("cove.app-workspace.v1", JSON.stringify({ recent: [ledger.id] }));
  renderLibrary();
  fireEvent.click(await screen.findByRole("button", { name: "Recent 1" }));
  expect(screen.queryByRole("link", { name: escapedApp.name })).toBeNull();
  expect(screen.getByRole("link", { name: "Mac window" }).getAttribute("href")).toBe("cove://window/" + ledger.id + "/main");
  expect(screen.getByRole("button", { name: "Use in Chat" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "All apps 2" }));
  fireEvent.keyDown(document, { key: "/" });
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
  expect(document.activeElement).toBe(screen.getByRole("link", { name: ledger.name }));
  fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
  expect(document.activeElement).toBe(screen.getByRole("link", { name: escapedApp.name }));
  fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
  fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Enter" });
  expect(location.pathname).toBe("/apps/" + ledger.id);
});

test("Dropping a single archive on an empty library always opens review before installation", async () => {
  const updates = vi.spyOn(browserApps, "updates");
  const preview = vi.spyOn(browserApps, "preview").mockResolvedValue({ id: "review", manifest: ledger.manifest, matches: [] });
  const install = vi.spyOn(browserApps, "install");
  renderLibrary([]);
  await screen.findByText("No installed apps yet");
  const file = new File(["fixture"], "ledger.coveapp");
  fireEvent.drop(window, { dataTransfer: { types: ["Files"], files: [file, file] } });
  expect(preview).not.toHaveBeenCalled();
  fireEvent.drop(window, { dataTransfer: { types: ["Files"], files: [file] } });
  await screen.findByRole("dialog", { name: "Install app" });
  expect(preview).toHaveBeenCalledWith([file], false);
  expect(install).not.toHaveBeenCalled();
  expect(updates).not.toHaveBeenCalled();
});

test("Custom groups and manual order are preserved across library visits", async () => {
  const first = renderLibrary();
  await cardAction("Move to group");
  fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "Finance" } });
  fireEvent.click(screen.getByRole("button", { name: "New group" }));
  await cardAction("Earlier");
  first.unmount();
  renderLibrary();
  await screen.findByRole("link", { name: "Ledger" });
  expect(screen.getAllByRole("heading", { level: 3 })[0].textContent).toBe("Ledger");
  fireEvent.click(screen.getByRole("button", { name: "Finance 1" }));
  expect(screen.queryByRole("link", { name: escapedApp.name })).toBeNull();
  expect(screen.getByRole("link", { name: ledger.name })).toBeTruthy();
});

test.each(["Pinned", "Finance"])("Opening an app and returning keeps search and the %s view", async view => {
  localStorage.setItem("cove.app-workspace.v1", JSON.stringify({ pinned: [ledger.id] }));
  renderLibrary();
  if (view === "Finance") {
    await cardAction("Move to group");
    fireEvent.change(screen.getByLabelText("Group name"), { target: { value: view } });
    fireEvent.click(screen.getByRole("button", { name: "New group" }));
  }
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(view + ".*1") }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ledg" } });
  fireEvent.click(screen.getByRole("link", { name: ledger.name }));
  expect(screen.getByText("App interface")).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "My apps" }));

  const selectedView = screen.getByRole("button", { name: view + " 1" });
  expect(selectedView.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "ledg");
  expect(screen.getByRole("link", { name: ledger.name })).toBeTruthy();
  expect(screen.queryByRole("link", { name: escapedApp.name })).toBeNull();
});

test("Rename changes only the copy name and stays in the library", async () => {
  const configure = vi.spyOn(browserApps, "configure").mockResolvedValue(ledger);
  renderLibrary();
  await cardAction("Rename");
  fireEvent.change(screen.getByLabelText("App name"), { target: { value: " Daily ledger " } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(configure).toHaveBeenCalledWith({ ...ledger, name: "Daily ledger" });
  expect(location.pathname).toBe("/apps");
});

test("Update review shows the compatible version, changed permissions and local task status", async () => {
  const updates = vi.spyOn(browserApps, "updates").mockResolvedValue({
    [ledger.id]: { from: "1.0.0", version: "2.0.0", features: ["Export totals"], added: ["files.save"], removed: ["files.open"] },
  });
  vi.spyOn(browserApps, "status").mockResolvedValue({
    [ledger.id]: { running: false, background: 2, waiting: 1, approval: false, failed: false, pendingUpgrade: false },
    [escapedApp.id]: { running: true, background: 0, waiting: 0, approval: false, failed: false, pendingUpgrade: false },
  });
  renderLibrary();
  fireEvent.click(await screen.findByRole("button", { name: "Update to v2.0.0" }));
  expect(updates).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Export totals")).toBeTruthy();
  expect(screen.getByText(/New permissions requested: files.save/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "View release in catalog" }).getAttribute("href")).toBe("https://www.hicove.io/apps/test/escaped?version=2.0.0");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.getByText("2 tasks")).toBeTruthy();
  expect(screen.getByText("Waiting to save")).toBeTruthy();
  expect(screen.getByText("Running")).toBeTruthy();
});

test("Updates can be filtered and reviewed without changing the library search", async () => {
  const update = { from: "1.0.0", version: "2.0.0", features: ["Export totals"], added: ["files.save"], removed: [] };
  vi.spyOn(browserApps, "updates").mockResolvedValue({
    [ledger.id]: update, [escapedApp.id]: { ...update, added: [] },
  });
  renderLibrary([escapedApp, { ...ledger, manifest: { ...ledger.manifest, publisher: "books" } }]);
  const search = await screen.findByRole("searchbox");
  fireEvent.change(search, { target: { value: "escaped" } });
  fireEvent.click(await screen.findByRole("button", { name: /Updates.*2/ }));
  const review = within(screen.getByRole("dialog", { name: "App updates" }));
  const filter = review.getByRole("searchbox");
  const results = review.getByRole("region", { name: "Available updates" });
  results.scrollTop = 400;
  fireEvent.change(filter, { target: { value: "BOOKS" } });
  expect(results.scrollTop).toBe(0);
  expect(review.queryByRole("button", { name: /Escaped App/ })).toBeNull();
  fireEvent.change(filter, { target: { value: " LEDG " } });
  expect(review.queryByRole("button", { name: /Escaped App/ })).toBeNull();
  const entry = review.getByRole("button", { name: /Ledger.*New permissions/ });
  expect(entry.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(entry);
  expect(review.getByRole("link", { name: "View release in catalog" })).toBeTruthy();
  expect(review.getByText(/New permissions requested: files.save/)).toBeTruthy();
  fireEvent.change(filter, { target: { value: "missing" } });
  expect(review.getByText("No matching updates.")).toBeTruthy();
  fireEvent.click(review.getByRole("button", { name: "Clear update search" }));
  expect(document.activeElement).toBe(filter);
  expect(review.getByRole("button", { name: /Escaped App/ })).toBeTruthy();
  fireEvent.click(review.getByRole("button", { name: "Close" }));
  expect(search).toHaveProperty("value", "escaped");
});

test("The Mac window shortcut targets the current enabled app", async () => {
  window.history.replaceState(null, "", "/apps/" + ledger.id);
  const screenView = renderLibrary();
  const shortcut = await screen.findByRole("link", { name: "Open in Mac window" });
  expect(shortcut.getAttribute("href")).toBe("cove://window/" + ledger.id + "/main");
  screenView.unmount();
  renderLibrary([{ ...ledger, enabled: false }]);
  await screen.findByText("This app is disabled. Enable it in App settings.");
  expect(screen.queryByRole("link", { name: "Open in Mac window" })).toBeNull();
});

test("Storage is measured on demand and restore requires explicit confirmation", async () => {
  const storage = vi.spyOn(browserApps, "storage").mockResolvedValue({ database: 2048, backups: 0, package: 512 });
  const restore = vi.spyOn(browserApps, "restore").mockResolvedValue();
  const download = vi.spyOn(browserApps, "download").mockResolvedValue();
  renderLibrary();
  await screen.findByText("Ledger");
  expect(storage).not.toHaveBeenCalled();
  await cardAction("Storage and backups");
  await screen.findByText("2.0 KB");
  expect(storage).toHaveBeenCalledWith(ledger.id);
  fireEvent.click(screen.getByRole("button", { name: "Back up database" }));
  await waitFor(() => expect(download).toHaveBeenCalledWith(ledger, "database"));
  const file = new File(["fixture"], "ledger.sqlite");
  fireEvent.change(screen.getByLabelText("Restore an exported database"), { target: { files: [file] } });
  const confirm = await screen.findByRole("button", { name: "Restore database" });
  expect(restore).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(restore).toHaveBeenCalledWith(ledger, file));
});

test.each(["library", "settings"])("A pending database restore blocks version recovery in %s", async surface => {
  const app = { ...ledger, previousReleaseId: "previous" };
  vi.spyOn(browserApps, "storage").mockResolvedValue({ database: 2048, backups: 128, package: 512 });
  let finish!: () => void;
  const restore = vi.spyOn(browserApps, "restore").mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const recover = vi.spyOn(browserApps, "recover");
  renderLibrary([app]);
  if (surface === "library") {
    await cardAction("Storage and backups");
  } else {
    await cardAction("Manage");
  }
  const file = new File(["fixture"], "ledger.sqlite");
  fireEvent.change(screen.getByLabelText("Restore an exported database"), { target: { files: [file] } });
  fireEvent.click(await screen.findByRole("button", { name: "Restore database" }));
  await waitFor(() => expect(restore).toHaveBeenCalledWith(app, file));
  const recovery = screen.getByRole<HTMLButtonElement>("button", { name: "Recover previous version" });
  expect(recovery.disabled).toBe(true);
  fireEvent.click(recovery);
  expect(recover).not.toHaveBeenCalled();
  await act(async () => finish());
});

test("Checks can be disabled across visits and retried manually after an offline error", async () => {
  const updates = vi.spyOn(browserApps, "updates").mockRejectedValueOnce(new Error("Offline")).mockResolvedValue({});
  const first = renderLibrary();
  fireEvent.click(await screen.findByRole("button", { name: /^Updates/ }));
  await screen.findByText("Could not check for updates.");
  fireEvent.click(screen.getByRole("checkbox", { name: /Check automatically/ }));
  first.unmount();
  renderLibrary();
  fireEvent.click(await screen.findByRole("button", { name: "Updates" }));
  expect(updates).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Check now" }));
  await screen.findByText("No newer compatible stable releases found.");
  expect(updates).toHaveBeenCalledTimes(2);
});

test("An update failure is visible in review and on the affected card only", async () => {
  vi.spyOn(browserApps, "preview").mockResolvedValue({
    id: "preview", manifest: { ...ledger.manifest, version: "1.1.0" }, matches: [ledger],
  });
  vi.spyOn(browserApps, "install").mockRejectedValue(new Error("Signature mismatch"));
  renderLibrary();
  await screen.findByText("Ledger");
  fireEvent.drop(window, { dataTransfer: { types: ["Files"], files: [new File(["test"], "ledger.coveapp")] } });
  fireEvent.click(await screen.findByRole("button", { name: "Back up & update" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Signature mismatch");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alert")).toBeNull();
  const badge = await screen.findByRole("button", { name: "Update failed" });
  expect(badge.closest("article")?.querySelector("h3")?.textContent).toBe(ledger.name);
});

test.each(["cancel", "escape", "unmount", "late upload"])("An abandoned import frees its review on %s", async exit => {
  const discard = vi.spyOn(browserApps, "discardReview").mockResolvedValue();
  const preview = { id: "review", manifest: ledger.manifest, matches: [] };
  let finish!: (value: typeof preview) => void;
  vi.spyOn(browserApps, "preview").mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const view = renderLibrary([]);
  await screen.findByText("No installed apps yet");
  fireEvent.drop(window, { dataTransfer: { types: ["Files"], files: [new File(["test"], "ledger.coveapp")] } });
  if (exit === "late upload") view.unmount();
  await act(async () => finish(preview));
  if (exit === "cancel") fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  if (exit === "escape") fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  if (exit === "unmount") view.unmount();
  await waitFor(() => expect(discard).toHaveBeenCalledWith("review"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(discard).toHaveBeenCalledTimes(1);
});

test("A failed install releases the review only after leaving", async () => {
  const discard = vi.spyOn(browserApps, "discardReview").mockResolvedValue();
  vi.spyOn(browserApps, "preview").mockResolvedValue({ id: "review", manifest: ledger.manifest, matches: [] });
  let fail!: () => void;
  vi.spyOn(browserApps, "install").mockReturnValue(new Promise((_, reject) => { fail = () => reject(new Error("Failed")); }));
  const view = renderLibrary([]);
  await screen.findByText("No installed apps yet");
  fireEvent.drop(window, { dataTransfer: { types: ["Files"], files: [new File(["test"], "ledger.coveapp")] } });
  fireEvent.click(await screen.findByRole("button", { name: "Install app" }));
  view.unmount();
  expect(discard).not.toHaveBeenCalled();
  await act(async () => fail());
  expect(discard).toHaveBeenCalledWith("review");
});

test("settings disclose original audio access and reviewed audio and video exports", async () => {
  const grants = ["audio.open", "files.save"];
  const app = { ...ledger, grants, manifest: { ...ledger.manifest, capabilities: grants } };
  renderLibrary([app]);
  await cardAction("Manage");
  const audio = await screen.findByRole("checkbox", { name: /audio file I choose, including its name and embedded metadata/ });
  expect(audio.getAttribute("aria-checked")).toBe("true");
  const access = await screen.findByRole("checkbox", { name: /WAV audio.*videos or photo archives for my review before export/ });
  expect(access.getAttribute("aria-checked")).toBe("true");
});

test("install discloses original audio access and reviewed audio and video exports", async () => {
  const manifest = { ...ledger.manifest, capabilities: ["audio.open", "files.save"] };
  vi.spyOn(browserApps, "preview").mockResolvedValue({ id: "review", manifest, matches: [] });
  vi.spyOn(browserApps, "discardReview").mockResolvedValue();
  renderLibrary([]);
  await screen.findByText("No installed apps yet");
  fireEvent.drop(window, { dataTransfer: { types: ["Files"], files: [new File(["test"], "ledger.coveapp")] } });
  expect(await screen.findByRole("checkbox", { name: /audio file I choose, including its name and embedded metadata/ })).toBeTruthy();
  expect(await screen.findByRole("checkbox", { name: /WAV audio.*videos or photo archives for my review before export/ })).toBeTruthy();
});

test("the camera grant identifies Mac and phone photo limits and can be revoked in App settings", async () => {
  const grants = ["camera.capture"];
  const app = { ...ledger, grants, manifest: { ...ledger.manifest, capabilities: grants } };
  const save = vi.spyOn(browserApps, "configure").mockResolvedValue({ ...app, grants: [] });
  renderLibrary([app]);
  await cardAction("Manage");
  const access = await screen.findByRole("checkbox", { name: /Receive up to four still photos per Mac camera session or up to three photos I review on a paired phone/ });
  expect(access.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(access);
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: app.id, grants: [] })));
});

test("disabling AI in App settings clears external access and keeps other grants", async () => {
  const grants = ["chat.attach", "ai.generate"];
  const app = { ...ledger, grants, cloudEnabled: true, manifest: { ...ledger.manifest, capabilities: grants } };
  const save = vi.spyOn(browserApps, "configure").mockResolvedValue({ ...app, grants: ["chat.attach"], cloudEnabled: false });
  renderLibrary([app]);
  await cardAction("Manage");
  const ai = await screen.findByRole("checkbox", { name: /Use Cove's selected AI model/ });
  const cloud = { name: /Allow external\/compatible AI/ };
  expect(screen.getByRole("checkbox", cloud).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(ai);
  expect(screen.queryByRole("checkbox", cloud)).toBeNull();
  fireEvent.click(ai);
  expect(screen.getByRole("checkbox", cloud).getAttribute("aria-checked")).toBe("false");
  fireEvent.click(screen.getByRole("checkbox", cloud));
  fireEvent.click(ai);
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    id: app.id, grants: ["chat.attach"], cloudEnabled: false,
  })));
});

test("App settings skip disabled AI and retry a denied catalog only on request", async () => {
  const catalog = vi.spyOn(api, "getProviderCatalog")
    .mockRejectedValueOnce(new Error("Denied"))
    .mockResolvedValue({ models: ["model"] });
  const app = { ...ledger, providerId: "provider", manifest: { ...ledger.manifest, capabilities: ["ai.generate"] } };
  renderLibrary([app]);
  await cardAction("Manage");
  const access = await screen.findByRole("checkbox", { name: /Use Cove's selected AI model/ });
  expect(catalog).not.toHaveBeenCalled();
  fireEvent.click(access);
  const retry = await screen.findByRole("button", { name: "Retry" });
  try {
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });
    expect(catalog).toHaveBeenCalledExactlyOnceWith("provider");
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(catalog).toHaveBeenCalledTimes(2);
  } finally {
    focusManager.setFocused(undefined);
    onlineManager.setOnline(true);
  }
});

test.each([
  { input: "direct selection", manifest: { ...escapedApp.manifest, accepts: [{ type: "cove.browser-selection/1" }] } },
  { input: "direct table", manifest: { ...escapedApp.manifest, accepts: [{ type: "cove.browser-table/1" }] } },
  { input: "optional", manifest: escapedApp.manifest, chromeSetupAvailable: true },
])("A $input receiver opens Chrome setup without leaving the app or issuing a code", async ({ input, ...fields }) => {
  const app = { ...escapedApp, ...fields };
  window.history.replaceState(null, "", "/apps/" + app.id);
  renderLibrary([app]);
  fireEvent.click(await screen.findByRole("button", { name: "Connect Chrome" }));
  expect(screen.getByRole("button", { name: "Create pairing code" })).toBeTruthy();
  expect(screen.getByText("Extensions → Ask Cove")).toBeTruthy();
  expect(screen.getByText("Save to Reading Inbox")).toBeTruthy();
  expect(screen.getByText("Page access → Manage sites")).toBeTruthy();
  expect(screen.queryByLabelText("Pairing code")).toBeNull();
  expect(screen.queryByText("Revoke Chrome access")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.getByText("App interface")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Set up Chrome" }));
  expect(screen.getByRole("button", { name: "Create pairing code" })).toBeTruthy();
  expect(screen.queryByLabelText("Pairing code")).toBeNull();
});

test.each([
  { ...escapedApp, enabled: false, chromeSetupAvailable: true },
  escapedApp,
])("Chrome setup stays hidden for disabled or unrelated copies (enabled: $enabled)", async app => {
  window.history.replaceState(null, "", "/apps/" + app.id);
  renderLibrary([app]);
  await screen.findByRole("button", { name: "App settings" });
  expect(screen.queryByRole("button", { name: "Connect Chrome" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Set up Chrome" })).toBeNull();
});
