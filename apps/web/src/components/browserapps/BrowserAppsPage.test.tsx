// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { BrowserAppsPage } from "./BrowserAppsPage";

vi.mock("@/api/hooks/useSession", () => ({
  useLocalSession: () => ({ status: "success" }),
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
