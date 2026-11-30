// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { AppWorkspaceProvider, useAppWorkspace } from "./AppWorkspaceContext";
import { AppSidePanel } from "./AppSidePanel";

const id = "11111111-1111-4111-8111-111111111111";
vi.mock("./BrowserAppFrame", () => ({
  BrowserAppFrame: () => <input aria-label="App edit" defaultValue="" />,
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});
function Controls() {
  const workspace = useAppWorkspace()!;
  return (
    <>
      <button onClick={() => workspace.open(vi.fn(), id)}>Open copy</button>
      <AppSidePanel />
    </>
  );
}
test("reopening and expanding the same copy retain its live UI, closing returns to Chat", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.spyOn(browserApps, "list").mockResolvedValue({
    enabled: true,
    apps: [
      {
        id,
        name: "Notes",
        generation: 1,
        enabled: true,
        manifest: { name: "Notes", actions: [{ name: "notes.list" }] },
      },
    ] as BrowserApp[],
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false, gcTime: 0 } },
        })
      }
    >
      <AppWorkspaceProvider>
        <Controls />
      </AppWorkspaceProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Open copy"));
  const edit = await screen.findByRole("textbox", { name: "App edit" });
  fireEvent.change(edit, { target: { value: "Unsent edit" } });
  fireEvent.click(screen.getByText("Open copy"));
  expect(screen.getByRole("textbox", { name: "App edit" })).toBe(edit);
  fireEvent.click(screen.getByLabelText("App actions"));
  expect(
    screen.getByLabelText("App actions").getAttribute("aria-expanded"),
  ).toBe("true");
  expect(screen.getByRole("textbox", { name: "App edit" })).toBe(edit);
  fireEvent.click(screen.getByLabelText("Expand app panel"));
  expect((screen.getByLabelText("App edit") as HTMLInputElement).value).toBe(
    "Unsent edit",
  );
  fireEvent.click(screen.getByLabelText("Close app panel"));
  expect(screen.queryByLabelText("App workspace")).toBeNull();
});
