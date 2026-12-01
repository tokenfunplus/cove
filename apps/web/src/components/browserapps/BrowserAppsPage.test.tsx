// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { BrowserAppsPage } from "./BrowserAppsPage";
import { navigateWorkspace } from "@/lib/workspace-navigation";

vi.mock("@/api/hooks/useSession", () => ({
  useLocalSession: () => ({ status: "success" }),
}));
vi.mock("./BrowserAppFrame", () => ({
  BrowserAppFrame: () => <p>App interface</p>,
}));
vi.mock("@/api/client", () => ({
  request: async (path: string) =>
    path.endsWith("/tasks") ? { tasks: [] } : [],
  fetchLocalService: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
beforeEach(() => window.history.replaceState(null, "", "/apps"));

test("App icon preserves literal percent signs and Unicode path segments", async () => {
  const app: BrowserApp = {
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
    expect(window.location.pathname).toBe(
      leave ? destination : "/apps/" + app.id,
    );
    if (!leave)
      expect(
        screen.queryByRole("button", { name: "Save settings" }),
      ).toBeNull();
  },
);
