// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import {
  AppDraftScope,
  AppWorkspaceProvider,
  useAppWorkspace,
} from "@/components/browserapps/AppWorkspaceContext";
import { useState, type ComponentProps } from "react";
import type { BrowserAppFrame } from "@/components/browserapps/BrowserAppFrame";
import type { LiveAppEditor } from "@/components/browserapps/AppWorkspaceContext";
import type { AppReference } from "@cove/api-contract";
import { chatPanelMode } from "@/lib/chat/app-suggestions";
import { PromptToApp } from "./PromptToApp";
import { setupControlTests } from "@/test/control-helpers";

let frame: ComponentProps<typeof BrowserAppFrame>;
vi.mock("@/components/browserapps/BrowserAppFrame", () => ({
  BrowserAppFrame: (props: typeof frame) => {
    frame = props;
    const { surface, suggestedText } = props;
    return <div data-testid="live">{JSON.stringify({ surface, suggestedText })}</div>;
  },
}));
setupControlTests();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const app = {
  name: "Notebook",
  id: "one",
  releaseId: "r1",
  generation: 1,
  enabled: true,
  grants: ["chat.attach"],
  manifest: { actions: [{ name: "chat.edit", description: "Revise the list", inputSchema: {
    type: "object", properties: { text: { type: "string" } },
  } }], views: { panel: "index.html", accepts: ["text/plain"] } },
} as unknown as BrowserApp;
const text = "Organize my reading list.";

function mount(next: BrowserApp, prompt = text, initial = app, localOnly = false) {
  const cache = new QueryClient();
  cache.setQueryData(["browser-apps"], { enabled: true, apps: [initial] });
  const list = vi.spyOn(browserApps, "list").mockResolvedValue({ enabled: true, apps: [next] });
  const bind = vi.fn(() => vi.fn());
  function Panel() {
    const workspace = useAppWorkspace()!;
    return <output>{JSON.stringify(workspace.panel?.handoff ?? null)}</output>;
  }
  function Choose() {
    const [open, setOpen] = useState(false);
    return open
      ? <PromptToApp app={initial} close={() => setOpen(false)} text={prompt} localOnly={localOnly} />
      : <button onClick={() => setOpen(true)}>Open Notebook in chat</button>;
  }
  render(
    <QueryClientProvider client={cache}>
      <AppWorkspaceProvider>
        <AppDraftScope value={bind}>
          <Choose />
          <Panel />
        </AppDraftScope>
      </AppWorkspaceProvider>
    </QueryClientProvider>,
  );
  return { list, bind };
}
test("sharing hands off exactly the submitted passage after a click", async () => {
  const copy = { ...app, revision: 3 };
  const { list, bind } = mount(copy, text, copy, true);
  expect(bind).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Open Notebook in chat" }));
  fireEvent.click(screen.getByText("Use side panel"));
  await waitFor(() => expect(bind).toHaveBeenCalledTimes(1));
  expect(list).toHaveBeenCalledTimes(1);
  expect(JSON.parse(screen.getByRole("status").textContent!)).toEqual({
    instanceId: "one",
    releaseId: "r1",
    generation: 1,
    revision: 3,
    localOnly: true,
    source: { origin: "passage", text },
  });
});
test.each([
  { ...app, enabled: false },
  { ...app, releaseId: "r2" },
  { ...app, generation: 2 },
])("withholds text if the destination changes", async (next) => {
  const { bind } = mount(next);
  fireEvent.click(screen.getByRole("button"));
  fireEvent.click(screen.getByText("Allow once in chat"));
  await screen.findByText(/unavailable or changed/);
  expect(bind).not.toHaveBeenCalled();
});
test("oversized prompts never reach the app", () => {
  const { bind, list } = mount(app, "x".repeat(12001));
  fireEvent.click(screen.getByText("Open Notebook in chat"));
  expect(screen.queryByText("Allow once in chat")).toBeNull();
  expect(bind).not.toHaveBeenCalled();
  expect(list).not.toHaveBeenCalled();
});

test.each([
  { ...app, grants: [] },
  { ...app, enabled: false },
  { ...app, manifest: { ...app.manifest, actions: [] } },
  { ...app, manifest: { ...app.manifest, actions: [{ ...app.manifest.actions![0]!, name: "notes.delete" }] } },
])("ordinary panels cannot opt into chat implicitly", initial => {
  expect(chatPanelMode(initial)).toBeUndefined();
});

test("other apps never receive a prompt", () => {
  expect(chatPanelMode({ ...app, manifest: { ...app.manifest, views: { panel: "p.html" } } })).toBeUndefined();
});

test("the app receives nothing until approval and the panel closes without retaining consent", async () => {
  const { list, bind } = mount(app);
  const open = () => fireEvent.click(screen.getByText("Open Notebook in chat"));
  open();
  expect(screen.queryByTestId("live")).toBeNull();
  fireEvent.click(screen.getByText("Cancel"));
  expect(bind).not.toHaveBeenCalled();
  expect(list).not.toHaveBeenCalled();
  open();
  fireEvent.click(screen.getByText("Allow once in chat"));
  expect(JSON.parse((await screen.findByTestId("live")).textContent!)).toEqual({
    surface: "panel",
    suggestedText: { text, origin: "passage", placement: "chat" },
  });
  fireEvent.click(screen.getByLabelText("Close live app"));
  open();
  expect(screen.queryByTestId("live")).toBeNull();
  expect(bind).toHaveBeenCalledTimes(1);
});
test("cancelling a pending inventory check prevents late delivery", async () => {
  const { list, bind } = mount(app);
  let complete!: () => void;
  list.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = () => resolve({ enabled: true, apps: [app] });
      }),
  );
  fireEvent.click(screen.getByText("Open Notebook in chat"));
  fireEvent.click(screen.getByText("Allow once in chat"));
  fireEvent.click(screen.getByText("Cancel"));
  complete();
  await waitFor(() => expect(screen.getByText("Open Notebook in chat")).toBeTruthy());
  expect(bind).not.toHaveBeenCalled();
});

test("an edit is bound to the reviewed selection and its receipt cannot confirm a missing publication", async () => {
  const copy = { ...app, revision: 3, grants: ["chat.attach"],
    manifest: { ...app.manifest, actions: [{ name: "chat.edit", description: "Revise a list", inputSchema: {
      type: "object", properties: { text: { type: "string" } },
    } }] },
  } as BrowserApp;
  const client = new QueryClient();
  const data = { enabled: true, apps: [copy] };
  client.setQueryData(["browser-apps"], data);
  vi.spyOn(browserApps, "list").mockResolvedValue(data);
  vi.spyOn(browserApps, "context").mockImplementation(async (_app, result) =>
    ({ instance: copy.id, release: copy.releaseId, result }) as AppReference);
  const consume = vi.fn().mockReturnValue(true);
  let editor: LiveAppEditor | undefined;
  function Card() {
    editor = useAppWorkspace()?.liveAppEditor;
    return <PromptToApp app={copy} close={vi.fn()} text={text} slot={{ messageId: "m", stage: async (selection, capture) => {
      await capture();
      return { selection, consume };
    } }} />;
  }
  render(<QueryClientProvider client={client}><AppWorkspaceProvider>
    <AppDraftScope value={() => vi.fn()}><Card /></AppDraftScope>
  </AppWorkspaceProvider></QueryClientProvider>);
  fireEvent.click(screen.getByText("Allow once in chat"));
  await screen.findByTestId("live");
  const publish = () => act(async () => { await frame.updateReply!("Two chapters", () => true, undefined, "first-selection"); });
  await act(async () => { await frame.updateReply!("Draft", () => true, undefined, "pending", false); });
  expect(editor!.selection).toBeUndefined();
  expect(editor!.submit("Add a chapter")).toBe(false);
  await publish();
  act(() => { expect(editor!.submit("Add a chapter")).toBe(true); });
  expect(frame.reviewedAction!.chatRevision).toBe(copy.revision);
  expect(frame.reviewedAction!.selectionId).toBe("first-selection");
  let dispatch!: () => boolean;
  let reject!: () => void;
  frame.reviewedAction!.start((_, admit) => new Promise((_resolve, fail) => {
    dispatch = admit;
    reject = () => fail(new Error("Changed"));
  }));
  // Even a republication of identical text must invalidate the prior approval.
  await publish();
  expect(dispatch()).toBe(false);
  expect(consume).not.toHaveBeenCalled();
  await act(async () => reject());
  expect(screen.getByText(/Edit not sent/)).toBeTruthy();

  // A suspended page can resume and process a response before its timeout callback.
  const wall = vi.spyOn(Date, "now").mockReturnValue(60_000);
  const elapsed = vi.spyOn(performance, "now").mockReturnValue(100);
  try {
    act(() => { expect(editor!.submit("Delayed edit")).toBe(true); });
    let admitted: boolean | undefined;
    await act(async () => {
      frame.reviewedAction!.start(async (_, admit) => {
        wall.mockReturnValue(1_000);
        elapsed.mockReturnValue(10_100);
        admitted = admit();
        throw new Error("Expired");
      });
    });
    expect(admitted).toBe(false);
    expect(consume).not.toHaveBeenCalled();
    expect(editor!.busy).toBe(false);
  } finally {
    elapsed.mockRestore();
    wall.mockRestore();
  }

  act(() => { expect(editor!.submit("Add a chapter")).toBe(true); });
  await act(async () => {
    frame.reviewedAction!.start(async (_, admit) => {
      expect(admit()).toBe(true);
      expect(admit()).toBe(false);
      return { text: "List changed." };
    });
  });
  expect(consume).toHaveBeenCalledOnce();
  expect(screen.getByText(/Chat has no confirmed update/)).toBeTruthy();
  expect(editor!.submit("Add a chapter")).toBe(false);
  await publish();
  expect(screen.getByText(/latest shared selection/)).toBeTruthy();

  vi.useFakeTimers();
  try {
    let acknowledge!: () => void;
    act(() => { expect(editor!.submit("Revise the list")).toBe(true); });
    act(() => {
      frame.reviewedAction!.start((_, admit) => new Promise(resolve => {
        expect(admit()).toBe(true);
        acknowledge = () => resolve({ text: "Late confirmation" });
      }));
    });
    expect(editor!.busy).toBe(true);
    act(() => { vi.advanceTimersByTime(30000); });
    expect(editor!.busy).toBe(false);
    expect(screen.getByText(/could not be confirmed/)).toBeTruthy();
    await act(async () => acknowledge());
    expect(screen.queryByText("Late confirmation")).toBeNull();
    expect(editor!.submit("Repeat")).toBe(false);
  } finally {
    vi.useRealTimers();
  }
  await publish();
  act(() => { expect(editor!.submit("Add two chapters")).toBe(true); });
  act(() => {
    frame.reviewedAction!.start((_, admit) => new Promise((_resolve, fail) => {
      expect(admit()).toBe(true);
      reject = () => fail(new Error("Closed"));
    }));
  });
  fireEvent.click(screen.getByRole("button", { name: "Close live app" }));
  await act(async () => reject());
  expect(screen.getByText(/check it before repeating the edit/)).toBeTruthy();
  expect(editor).toBeUndefined();
});

test.each([
  ["view", true, false],
  ["summary", false, false],
  ["summary", true, true],
] as const)("chat panel %s with grant %s limits sharing", async (mode, granted, shares) => {
  const sample: BrowserApp = { ...app, grants: granted ? ["chat.attach"] : [],
    manifest: { ...app.manifest, actions: [], views: { ...app.manifest.views, chat: mode } } };
  const data = { enabled: true, apps: [sample] };
  const client = new QueryClient();
  client.setQueryData(["browser-apps"], data);
  vi.spyOn(browserApps, "list").mockResolvedValue(data);
  let editor: LiveAppEditor | undefined;
  const consume = vi.fn();
  const stage = vi.fn(async selection => ({ selection, consume }));
  function Example() {
    editor = useAppWorkspace()?.liveAppEditor;
    return <PromptToApp app={sample} close={vi.fn()} text={text} slot={{ messageId: "m", stage }} />;
  }
  render(<QueryClientProvider client={client}><AppWorkspaceProvider>
    <AppDraftScope value={() => vi.fn()}><Example /></AppDraftScope>
  </AppWorkspaceProvider></QueryClientProvider>);
  expect(!!screen.queryByRole("checkbox")).toBe(shares);
  expect(screen.queryByText(/Use Edit in/)).toBeNull();
  fireEvent.click(screen.getByText("Allow once in chat"));
  await screen.findByTestId("live");
  expect(!!frame.updateReply).toBe(shares);
  if (shares) {
    await act(async () => { await frame.updateReply!("Chapter one", () => true); });
    expect(stage).toHaveBeenCalledOnce();
  }
  expect(editor).toBeUndefined();
});

test("declining summary sharing also withholds the editor", async () => {
  const data = { enabled: true, apps: [app] };
  const client = new QueryClient();
  client.setQueryData(["browser-apps"], data);
  vi.spyOn(browserApps, "list").mockResolvedValue(data);
  render(<QueryClientProvider client={client}><AppWorkspaceProvider>
    <AppDraftScope value={() => vi.fn()}>
      <PromptToApp app={app} close={vi.fn()} text={text} slot={{ messageId: "m", stage: vi.fn() }} />
    </AppDraftScope>
  </AppWorkspaceProvider></QueryClientProvider>);
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.queryByText(/Use Edit in/)).toBeNull();
  fireEvent.click(screen.getByText("Allow once in chat"));
  await screen.findByTestId("live");
  expect(frame.updateReply).toBeUndefined();
  expect(screen.getByText(/Sharing off/)).toBeTruthy();
});

test("explicit view mode overrides a compatible edit action and an existing grant", () => {
  expect(chatPanelMode({ ...app, manifest: { ...app.manifest,
    views: { ...app.manifest.views, chat: "view" },
  } })).toBe("view");
});

test("changing consent during the refresh invalidates the pending approval", async () => {
  const data = { enabled: true, apps: [app] };
  const client = new QueryClient();
  client.setQueryData(["browser-apps"], data);
  let finish!: (result: typeof data) => void;
  const pending = new Promise<typeof data>(resolve => { finish = resolve; });
  const refresh = vi.spyOn(browserApps, "list").mockReturnValueOnce(pending).mockResolvedValue(data);
  const bind = vi.fn(() => vi.fn());
  render(<QueryClientProvider client={client}><AppWorkspaceProvider>
    <AppDraftScope value={bind}>
      <PromptToApp app={app} close={vi.fn()} text={text} slot={{messageId: "m", stage: vi.fn()}} />
    </AppDraftScope>
  </AppWorkspaceProvider></QueryClientProvider>);
  const allow = screen.getByRole("button", { name: "Allow once in chat" });
  fireEvent.click(allow);
  await waitFor(() => expect(allow.hasAttribute("disabled")).toBe(true));
  fireEvent.click(screen.getByRole("checkbox"));
  await act(async () => finish(data));
  await waitFor(() => expect(allow.hasAttribute("disabled")).toBe(false));
  expect(bind).not.toHaveBeenCalled();
  expect(screen.queryByTestId("live")).toBeNull();
  fireEvent.click(allow);
  await screen.findByTestId("live");
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(frame.updateReply).toBeUndefined();
});

test("local-only policy survives losing the single-model reply slot", async () => {
  const data = { enabled: true, apps: [app] };
  const client = new QueryClient();
  client.setQueryData(["browser-apps"], data);
  vi.spyOn(browserApps, "list").mockResolvedValue(data);
  const slot = { messageId: "m", stage: vi.fn() };
  const card = (single: boolean) => <QueryClientProvider client={client}><AppWorkspaceProvider>
    <AppDraftScope value={() => vi.fn()}>
      <PromptToApp app={app} close={vi.fn()} text={text} localOnly slot={single ? slot : undefined} />
    </AppDraftScope>
  </AppWorkspaceProvider></QueryClientProvider>;
  const view = render(card(true));
  fireEvent.click(screen.getByText("Allow once in chat"));
  await screen.findByTestId("live");
  expect(frame.localOnly).toBe(true);
  expect(frame.updateReply).toBeDefined();
  view.rerender(card(false));
  expect(frame.localOnly).toBe(true);
  expect(frame.updateReply).toBeUndefined();
});
