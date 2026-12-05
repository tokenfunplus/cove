// @vitest-environment jsdom

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { miniApps } from "@/api/mini-apps";
import { browserApps } from "@/api/browser-apps";
import MiniAppsPage from "./MiniAppsPage";

const session = vi.hoisted(() => ({ isSuccess:true,isPending:false,status:"success",error:undefined as Error | undefined }));
vi.mock("@/api/hooks/useSession", () => ({ useLocalSession: () => session }));
vi.mock("@/api/hooks/useSettings", async (original) => ({
  ...await original<typeof import("@/api/hooks/useSettings")>(),
  useSettings: () => ({ data: { theme: "dark" } }),
}));
vi.mock("@/hooks/use-mini-app-scroll", () => ({
  useMiniAppScroll: () => ({}),
}));

beforeEach(() => {
  Object.assign(session,{isSuccess:true,isPending:false,status:"success",error:undefined});
  vi.spyOn(browserApps, "list").mockResolvedValue({ enabled: false, apps: [] });
  vi.spyOn(miniApps, "instances").mockResolvedValue({ instances: [] });
  vi.spyOn(miniApps, "releases").mockResolvedValue({ packages: [] });
  vi.spyOn(miniApps, "catalog").mockResolvedValue({ packages: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function show(path = "/apps", standalone = false) {
  window.history.replaceState(null, "", path);
  return render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false, gcTime: 0 } },
        })
      }
    >
      <MiniAppsPage attach={vi.fn()} standalone={standalone} />
    </QueryClientProvider>,
  );
}

test.each(["/apps", "/apps?section=catalog&app=cove%2Freview&version=1.0.0"])(
  "the local workspace at %s links to CoveWeb without a market or directory read",
  async (path) => {
    show(path);
    await screen.findByRole("heading", { name: "Your apps, your space." });
    expect(screen.queryByRole("link", { name: "App catalog" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Discover" })).toBeNull();
    const links = screen.getAllByRole("link", {
      name: "Browse apps on CoveWeb",
    });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.getAttribute("href")).toBe("https://www.hicove.io/apps");
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noreferrer");
    }
    expect(miniApps.catalog).not.toHaveBeenCalled();
  },
);

test("workspace search opens local tools without offering a local market", async () => {
  show();
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "Search workspace" }),
  );
  await screen.findByRole("dialog");
  expect(screen.getByRole("button", { name: /^My apps/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Discover apps/ })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Close search" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(miniApps.catalog).not.toHaveBeenCalled();
});

test("the public install deep link remains available without exposing a market", async () => {
  show("/apps/install/cove/review?version=1.0.0");
  await screen.findByRole("region", { name: "Install from CoveWeb" });
  expect(miniApps.catalog).toHaveBeenCalledOnce();
  expect(screen.queryByRole("heading", { name: "App catalog" })).toBeNull();
  expect(screen.queryByRole("link", { name: "App catalog" })).toBeNull();
  expect(
    screen
      .getByRole("link", { name: "View app on CoveWeb" })
      .getAttribute("href"),
  ).toBe("https://www.hicove.io/apps/cove/review?version=1.0.0");
});

test("Release source preserves the local page while hiding custom directory editing", async () => {
  vi.spyOn(miniApps, "catalogSettings").mockResolvedValue({
    url: "",
    public_key: "",
    mode: "default",
  });
  const save = vi.spyOn(miniApps, "saveCatalogSettings");
  show("/apps?section=settings");
  await screen.findByRole("heading", { name: "Release source" });
  await screen.findByText("No signed source configured");
  expect(
    screen.queryByRole("textbox", { name: "Ed25519 public key" }),
  ).toBeNull();
  expect(
    screen.queryByRole("textbox", { name: "HTTPS signed index URL" }),
  ).toBeNull();
  expect(save).not.toHaveBeenCalled();
  expect(miniApps.catalog).not.toHaveBeenCalled();
});

test("runtime discovery failure shows retry without entering the retired workspace", async () => {
  vi.mocked(browserApps.list).mockRejectedValue(new Error("unavailable"));
  show();
  await screen.findByRole("alert");
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Cove Chat" }).getAttribute("href")).toBe("/");
  expect(screen.getByRole("alert").textContent).toContain("unavailable");
  expect(miniApps.instances).not.toHaveBeenCalled();
});

test("session failure offers Launcher recovery without fetching runtime inventory", async () => {
  Object.assign(session,{isSuccess:false,status:"error",error:new Error("Session expired")});
  show();
  expect((await screen.findByRole("link",{name:"Open in Cove"})).getAttribute("href")).toBe("cove://apps");
  expect(screen.queryByText("Opening apps…")).toBeNull();
  expect(browserApps.list).not.toHaveBeenCalled();
});

test("session recovery preserves the requested install and version", async () => {
  Object.assign(session,{isSuccess:false,status:"error",error:new Error("Session expired")});
  show("/apps/install/cove/review?version=1.0.0");
  expect((await screen.findByRole("link",{name:"Open in Cove"})).getAttribute("href")).toBe("cove://install/cove/review?version=1.0.0");
});


test("a standalone app opens in the saved theme without mounting Chat", async () => {
  delete document.documentElement.dataset.theme;
  show("/apps", true);
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));
  delete document.documentElement.dataset.theme;
});
