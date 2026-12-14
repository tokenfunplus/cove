// @vitest-environment jsdom
import { cleanup, fireEvent, isInaccessible, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AppReference } from "@cove/api-contract";
import {
  AppDraftScope,
  AppWorkspaceProvider,
  useAppWorkspace,
} from "./AppWorkspaceContext";
import { BrowserAppReplyViews } from "./BrowserAppReplyViews";

afterEach(() => {
  cleanup();
  localStorage.clear();
});
const reference: AppReference = {
  format: "cove.app-context/1",
  instance: "copy",
  release: "matching",
  app: "notes",
  name: "Notes",
  version: "1.0.0",
  publisher: "example",
  capturedAt: "2026-12-14",
  result: {
    items: [
      {
        label: "Plan",
        detail: "Result 42\nTwo people",
        content: "Full source",
      },
    ],
  },
};
function Panel() {
  const workspace = useAppWorkspace();
  return (
    <output>
      {workspace?.panel?.saved?.snapshot.items?.[0].content ?? "No selection"}
    </output>
  );
}
function show(releaseId: string) {
  const client = new QueryClient();
  client.setQueryData(["browser-apps"], {
    apps: [
      {
        id: "copy",
        enabled: true,
        releaseId,
        generation: 1,
        manifest: { views: { inline: "inline.html" } },
      },
    ],
  });
  return render(
    <QueryClientProvider client={client}>
      <AppWorkspaceProvider>
        <AppDraftScope value={() => vi.fn()}>
          <BrowserAppReplyViews references={[reference]} />
          <Panel />
        </AppDraftScope>
      </AppWorkspaceProvider>
    </QueryClientProvider>,
  );
}
test("saved selection shows the summary before activation and keeps the full source", () => {
  const { container } = show("matching");
  expect(container.querySelector("iframe")).toBeNull();
  expect(screen.getByText("Result 42")).toBeTruthy();
  const toggle = screen.getByRole("button", { name: "View saved data" });
  const source = screen.getByText("Full source");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(isInaccessible(source)).toBe(true);
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(isInaccessible(source)).toBe(false);
  fireEvent.click(toggle);
  expect(isInaccessible(source)).toBe(true);
  fireEvent.click(screen.getByText("Open beside Chat"));
  expect(container.querySelector("output")?.textContent).toBe("Full source");
});
test("updated copies cannot render or receive an older saved selection", () => {
  show("other");
  expect(screen.queryByText("Open interactive view")).toBeNull();
  expect(screen.getByText("Full source")).toBeTruthy();
  fireEvent.click(screen.getByText("Open beside Chat"));
  expect(screen.getByText("No selection")).toBeTruthy();
});
