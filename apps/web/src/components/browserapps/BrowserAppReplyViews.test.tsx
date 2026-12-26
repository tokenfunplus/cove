// @vitest-environment jsdom
import { act, cleanup, fireEvent, isInaccessible, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as generations from "@/api/generations";
import type { AppReference, AttachmentSnapshot } from "@cove/api-contract";
import {
  AppDraftScope,
  AppWorkspaceProvider,
} from "./AppWorkspaceContext";
import { AppSidePanel } from "./AppSidePanel";
import { browserApps } from "@/api/browser-apps";
import { WorkspaceActiveContext } from "@/lib/workspace-active";
import { BrowserAppReplyViews } from "./BrowserAppReplyViews";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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
function show(releaseId: string, savedSource?: { batchId: string; documentId: string; selectionCandidate: boolean }) {
  vi.stubGlobal("matchMedia", () => ({
    matches: false, addEventListener() {}, removeEventListener() {},
  }));
  vi.spyOn(browserApps, "activity").mockResolvedValue(undefined);
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  vi.spyOn(browserApps, "list").mockRejectedValue(new Error("Refresh unavailable"));
  client.setQueryData(["browser-apps"], {
    enabled: true,
    apps: [{
      id: "copy", name: "Notes", enabled: true, releaseId, generation: 1, grants: [],
      manifest: { name: "Notes", entry: "index.html", capabilities: [], views: { inline: "inline.html" } },
    }],
  });
  const tree = (active: boolean) => (
    <QueryClientProvider client={client}>
      <AppWorkspaceProvider>
        <WorkspaceActiveContext value={active}>
          <AppDraftScope value={() => vi.fn()}>
            <BrowserAppReplyViews references={[{ ...reference, savedSource }]} />
            <AppSidePanel />
          </AppDraftScope>
        </WorkspaceActiveContext>
      </AppWorkspaceProvider>
    </QueryClientProvider>
  );
  const view = render(tree(true));
  return { ...view, client, setActive: (active: boolean) => view.rerender(tree(active)) };
}

function panelReady(documentId: string) {
  const source = document.querySelector<HTMLIFrameElement>("aside iframe")!.contentWindow!;
  const reply = vi.spyOn(source, "postMessage");
  act(() => {
    window.dispatchEvent(new MessageEvent("message", {
      source, origin: window.location.origin,
      data: { namespace: "cove-spike", type: "sdk-ready", documentId },
    }));
  });
  return () => reply.mock.calls.flatMap(([message]) =>
    message.type === "host-context" && Object.hasOwn(message.value, "handoff") ? [message.value.handoff] : [],
  );
}

test("a deferred reference with a selection filename keeps its ordinary inline view", async () => {
  vi.spyOn(generations, "getAttachmentSnapshot").mockResolvedValue({ app_context: reference } as AttachmentSnapshot);
  show("matching", { batchId: "batch", documentId: "doc", selectionCandidate: true });
  expect(await screen.findByText("Result 42")).toBeTruthy();
  expect(screen.getByRole("button", { name: "View saved data" })).toBeTruthy();
});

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
  expect(panelReady("first")()).toEqual([{ id: 1, snapshot: reference.result }]);
});
test("updated copies cannot render or receive an older saved selection", () => {
  show("other");
  expect(screen.queryByText("Open interactive view")).toBeNull();
  expect(screen.getByText("Full source")).toBeTruthy();
  fireEvent.click(screen.getByText("Open beside Chat"));
  expect(panelReady("updated")()).toEqual([]);
});

test("restoring the Chat workspace cannot replay a selection into a new panel document", () => {
  const view = show("matching");
  fireEvent.click(screen.getByText("Open beside Chat"));
  expect(panelReady("original")()).toHaveLength(1);
  view.setActive(false);
  expect(view.container.querySelector("aside iframe")).toBeNull();
  view.setActive(true);
  const received = panelReady("restored");
  expect(received()).toEqual([]);
  fireEvent.click(screen.getByText("Open beside Chat"));
  expect(received()).toEqual([{ id: 2, snapshot: reference.result }]);
});

test.each(["before", "after"])("a failed inventory refresh %s delivery preserves the one-time handoff", async timing => {
  const view = show("matching");
  const key = ["browser-apps"];
  const inventory = view.client.getQueryData(key);
  fireEvent.click(screen.getByText("Open beside Chat"));
  const selection = { id: 1, snapshot: reference.result };
  const delivered = timing === "after" ? panelReady("panel") : undefined;
  await act(async () => { await view.client.refetchQueries({ queryKey: key }); });
  expect(view.client.getQueryState(key)?.status).toBe("error");
  view.setActive(true);
  const received = delivered ?? panelReady("panel");
  expect(received()).toEqual(delivered ? [selection] : []);

  view.client.setQueryData(key, inventory);
  view.setActive(true);
  expect(received()).toEqual([selection]);
});
