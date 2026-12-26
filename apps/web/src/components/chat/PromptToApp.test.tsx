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
import type { ComponentProps } from "react";
import type { BrowserAppFrame } from "@/components/browserapps/BrowserAppFrame";
import type { MealEditor } from "@/components/browserapps/AppWorkspaceContext";
import type { AppReference } from "@cove/api-contract";
import { mealCommand } from "./meal-command";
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

test("meal edits understand everyday wording and keep uncertain requests in Chat", () => {
  const summary =
    "\u4eca\u665a\u63a8\u8350\u849c\u6ce5\u9ec4\u74dc\u3001\u725b\u8089\u7092\u996d\uff0c2 \u4eba\u4efd\u3002";
  for (const request of [
    "\u8fd9\u6b21\u6539\u6210 3 \u4eba\u4efd",
    "\u6539\u6210\u4e09\u4e2a\u4eba\u5403\u5427",
    "\u6211\u4eec\u4eca\u5929\u6709\u4e09\u4e2a\u4eba\u5403\u3002",
    "\u6211\u670b\u53cb\u4e5f\u8981\u6765\uff0c\u4ed6\u4e0d\u5403\u725b\u8089\uff0c\u6362\u4e00\u9053\u5427\u3002",
    "\u6539\u6210\u4e09\u4e2a\u4eba\u5403\uff0c\u5c11\u6cb9\u5c11\u76d0",
    "\u6362\u6389\u9ec4\u74dc\u5427",
    "there are three of us",
    "make it three and less oil and salt",
  ]) {
    expect(mealCommand(request, summary), request).toBe(true);
  }
  for (const request of [
    "\u670b\u53cb\u8981\u6765",
    "\u6211\u5bf9\u725b\u8089\u8fc7\u654f",
    "\u5982\u679c\u670b\u53cb\u6765\uff0c\u6539\u62103\u4eba\u4efd",
    "\u6211\u4eec\u4eca\u5929\u6709\u4e09\u4e2a\u4eba\u5403\u5417",
    "\u6539\u6210\u4e09\u4e2a\u4eba\u5403\uff0c\u522b\u7684\u83dc\u8fd8\u80fd\u9009\u4ec0\u4e48",
    "\u6362\u4e00\u9053\u5427",
    "change password to three",
  ]) {
    expect(mealCommand(request, summary), request).toBe(false);
  }
});

test("only explicit edits to the visible meal take the local path", () => {
  const summary =
    "\u4eca\u665a\u63a8\u8350\u7cd6\u918b\u9ec4\u74dc\u7247\u3001\u86cb\u7092\u996d\uff0c2 \u4eba\u4efd\u3002";
  for (const text of [
    "\u628a\u9ec4\u74dc\u6362\u6210\u522b\u7684\u83dc",
    "\u6539\u6210\u4e09\u4e2a\u4eba\u5403",
    "\u628a\u9ec4\u74dc\u6362\u6210\u756a\u8304\uff0c\u6539\u62103\u4efd\uff0c\u5141\u8bb8\u8865\u8d2d",
    "\u6362\u6389\u86cb\u7092\u996d",
  ]) {
    expect(mealCommand(text, summary)).toBe(true);
  }
  for (const text of [
    "\u628a\u7f8e\u5143\u6362\u6210\u6b27\u5143",
    "\u5982\u679c\u6539\u6210\u4e09\u4e2a\u4eba\u5403",
    "\u9ec4\u74dc\u6362\u6210\u522b\u7684\u83dc\u53ef\u4ee5\u5417\uff1f",
    "\u4e0d\u8981\u6362\u6389\u9ec4\u74dc",
    "\u6539\u6210\u4e09\u4e2a\u4eba\u5403\uff0c\u9884\u7b97\u591a\u5c11",
    "replace my password with another one",
    "make it three?",
  ]) {
    expect(mealCommand(text, summary)).toBe(false);
  }
  expect(mealCommand("swap cucumber for something else and make it three", "Cucumber ribbons")).toBe(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const app = {
  name: "Pantry",
  id: "one",
  releaseId: "r1",
  generation: 1,
  enabled: true,
  manifest: { views: { panel: "index.html", accepts: ["text/plain"] } },
} as BrowserApp;
const text = "I have two eggs. No shopping.";

function mount(next: BrowserApp, prompt = text, initial = app) {
  const cache = new QueryClient();
  cache.setQueryData(["browser-apps"], { enabled: true, apps: [initial] });
  const list = vi.spyOn(browserApps, "list").mockResolvedValue({ enabled: true, apps: [next] });
  const bind = vi.fn(() => vi.fn());
  function Panel() {
    const workspace = useAppWorkspace()!;
    return <output>{JSON.stringify(workspace.panel?.handoff ?? null)}</output>;
  }
  render(
    <QueryClientProvider client={cache}>
      <AppWorkspaceProvider>
        <AppDraftScope value={bind}>
          <PromptToApp text={prompt} />
          <Panel />
        </AppDraftScope>
      </AppWorkspaceProvider>
    </QueryClientProvider>,
  );
  return { list, bind };
}
test("sharing hands off exactly the submitted passage after a click", async () => {
  const { list, bind } = mount(app);
  expect(bind).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Open Pantry in chat" }));
  fireEvent.click(screen.getByText("Use side panel"));
  await waitFor(() => expect(bind).toHaveBeenCalledTimes(1));
  expect(list).toHaveBeenCalledTimes(1);
  expect(JSON.parse(screen.getByRole("status").textContent!)).toEqual({
    instanceId: "one",
    releaseId: "r1",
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
test("does not truncate or transfer oversized prompts", () => {
  const { list } = mount(app, "x".repeat(12001));
  expect(screen.queryByRole("button")).toBeNull();
  expect(list).not.toHaveBeenCalled();
});
test("other apps never receive a prompt", () => {
  mount(app, text, { ...app, manifest: { ...app.manifest, views: { panel: "p.html" } } });
  expect(screen.queryByRole("button")).toBeNull();
});

test("the app receives nothing until approval and the panel closes without retaining consent", async () => {
  const { list, bind } = mount(app);
  const open = () => fireEvent.click(screen.getByText("Open Pantry in chat"));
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
  fireEvent.click(screen.getByText("Open Pantry in chat"));
  fireEvent.click(screen.getByText("Allow once in chat"));
  fireEvent.click(screen.getByText("Cancel"));
  complete();
  await waitFor(() => expect(screen.getByText("Open Pantry in chat")).toBeTruthy());
  expect(bind).not.toHaveBeenCalled();
});

test("an edit is bound to the reviewed selection and its receipt cannot confirm a missing publication", async () => {
  const copy = { ...app, revision: 3, grants: ["chat.attach"],
    manifest: { ...app.manifest, actions: [{ name: "meals.edit", description: "Edit a meal", inputSchema: {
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
  let editor: MealEditor | undefined;
  function Card() {
    editor = useAppWorkspace()?.mealEditor;
    return <PromptToApp text={text} slot={{ messageId: "m", stage: async (selection, capture) => {
      await capture();
      return { selection, consume };
    } }} />;
  }
  render(<QueryClientProvider client={client}><AppWorkspaceProvider>
    <AppDraftScope value={() => vi.fn()}><Card /></AppDraftScope>
  </AppWorkspaceProvider></QueryClientProvider>);
  fireEvent.click(screen.getByText("Open Pantry in chat"));
  fireEvent.click(screen.getByText("Allow once in chat"));
  await screen.findByTestId("live");
  const publish = () => act(async () => { await frame.updateReply!("Rice, 2 servings", () => true); });
  await publish();
  act(() => { expect(editor!.submit("serve 3")).toBe(true); });
  expect(frame.reviewedAction!.chatRevision).toBe(copy.revision);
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

  act(() => { expect(editor!.submit("serve 3")).toBe(true); });
  await act(async () => {
    frame.reviewedAction!.start(async (_, admit) => {
      expect(admit()).toBe(true);
      expect(admit()).toBe(false);
      return { text: "Menu changed." };
    });
  });
  expect(consume).toHaveBeenCalledOnce();
  expect(screen.getByText(/Chat has no confirmed update/)).toBeTruthy();
  expect(editor!.submit("serve 3")).toBe(false);
  await publish();
  expect(screen.getByText(/latest shared selection/)).toBeTruthy();

  act(() => { expect(editor!.submit("serve 4")).toBe(true); });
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
