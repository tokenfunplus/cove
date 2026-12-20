// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import type { BrowserApp } from "@/api/browser-apps";
import { localSuggestions } from "@/api/local-suggestions";
import { approveReceipt } from "./ReceiptSave";
import ReceiptSuggestion, { type ReceiptDraft } from "./ReceiptSuggestion";

const ledger = {
  id: "travel",
  name: "Travel log",
  generation: 3,
  revision: 1,
  enabled: true,
  manifest: {
    publisher: "cove",
    app: "receipt-ledger",
    actions: [
      {
        name: "receipt.add",
        inputSchema: {
          type: "object",
          properties: Object.fromEntries(
            ["merchant", "date", "amount", "currency", "category", "notes"].map((key) => [
              key,
              { type: "string" },
            ]),
          ),
        },
      },
    ],
  },
} as BrowserApp;
const source =
  "\u6628\u5929\u5728\u57ce\u5e02\u51fa\u79df\u8f66\u6253\u8f66\u82b1\u4e86 38.50 \u5143\uff0c\u5e2e\u6211\u8bb0\u4e00\u7b14";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(text = source, apps = [ledger]) {
  const client = new QueryClient();
  client.setQueryData(["browser-apps"], { enabled: true, apps });
  const suggestions = {
    data: {
      matches: [{ kind: "app" as const, id: ledger.id, name: ledger.name }],
      memory_count: 0,
      proposals: [],
    },
    primary: "Detailed review",
    proposals: [],
    onOpen: vi.fn(),
    onApp: vi.fn(),
    onSkill: vi.fn(),
    onDismiss: vi.fn(),
  };
  function Draft() {
    const [state, update] = useState<ReceiptDraft>();
    return (
      <ReceiptSuggestion
        scope={{ conversationId: "chat", projectId: "project" }}
        source={text}
        state={state}
        update={update}
        suggestions={suggestions}
      />
    );
  }
  render(
    <QueryClientProvider client={client}>
      <Draft />
    </QueryClientProvider>,
  );
}

test("only look up categories after a click and never display an unrelated memory", async () => {
  const inspect = vi.spyOn(localSuggestions, "inspect").mockResolvedValue({
    memories: [
      "\u6253\u8f66\u8d39\u5f52\u5165\u4ea4\u901a\u7c7b",
      "\u6253\u8f66\u8d39\u5f52\u5165\u5dee\u65c5",
      "\u56fe\u4e66\u5f52\u5165\u79c1\u4eba\u8d44\u6599",
    ].map((text, i) => ({ id: String(i), text, scope: "global", revision: 1 })),
    matches: [],
    correction_count: 0,
    semantic_available: false,
    semantic_used: false,
  });
  setup();
  expect(screen.getByText("CNY 38.50")).toBeTruthy();
  expect(screen.queryByLabelText("Open suggested app: Travel log")).toBeNull();
  expect(inspect).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Find saved category"));
  await screen.findByText("Choose a category");
  expect(inspect).toHaveBeenCalledWith("chat", source, false, expect.any(AbortSignal), "project");
  expect(screen.queryByText(/\u79c1\u4eba\u8d44\u6599|\u6253\u8f66\u8d39\u5f52\u5165/)).toBeNull();
  fireEvent.click(screen.getByText("\u4ea4\u901a\u7c7b"));
  expect(screen.getByText(/From memory/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Remove category"));
  expect(screen.queryByText(/From memory/)).toBeNull();
  expect(document.querySelector("iframe")).toBeNull();
});

test("missing details must be reviewed before the App can open", () => {
  setup("\u6628\u5929\u6253\u8f66\u82b1\u4e86 58 \u5143");
  expect(screen.getByText(/Still needed.*merchant/)).toBeTruthy();
  expect(screen.queryByText("Save expense")).toBeNull();
  fireEvent.click(screen.getByText("Add details"));
  fireEvent.change(screen.getByLabelText("Merchant"), { target: { value: "City Taxi" } });
  fireEvent.click(screen.getByText("Apply changes"));
  expect(screen.getByText("City Taxi")).toBeTruthy();
  fireEvent.click(screen.getByText("Save expense"), { detail: 2 });
  expect(document.querySelector("iframe")).toBeNull();
});

test("allow a compatible installed app from a different publisher and never preselect among multiple", () => {
  const other = {
    ...ledger,
    id: "other",
    name: "Home budget",
    manifest: { ...ledger.manifest, publisher: "other", app: "home" },
  };
  setup(source, [ledger, other]);
  expect(screen.queryByText("Save expense")).toBeNull();
  fireEvent.click(screen.getByText("Home budget"));
  expect(screen.getByText("Save expense")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Change app: Home budget"));
  fireEvent.click(screen.getByText("Travel log"));
  expect(screen.getByLabelText("Change app: Travel log")).toBeTruthy();
  expect(document.querySelector("iframe")).toBeNull();
});

test.each([
  [source, []],
  [source, [{ ...ledger, enabled: false }]],
  [source, [{ ...ledger, manifest: { ...ledger.manifest, actions: [] } }]],
  [
    source,
    [
      {
        ...ledger,
        manifest: {
          ...ledger.manifest,
          actions: [{ name: "receipt.add", inputSchema: { type: "object", properties: {} } }],
        },
      },
    ],
  ],
] as [string, BrowserApp[]][])("no receipt action without a compatible installation %#", (text, apps) => {
  setup(text, apps);
  expect(screen.queryByText("Detailed review")).toBeNull();
  expect(screen.queryByText("Save expense")).toBeNull();
});

test.each([
  [source + "\uff0c\u4f18\u60e0 3 \u5143", [ledger]],
  [source + "\uff0c\u9000\u6b3e", [ledger]],
  ["\u6628\u5929\u5b9e\u4ed8 12 \u5143\u6216\u5b9e\u4ed8 15 \u5143", [ledger]],
] as [string, BrowserApp[]][])("fall back to detailed review for an unsafe handoff %#", (draft, apps) => {
  setup(draft, apps);
  expect(screen.getByText("Detailed review")).toBeTruthy();
  expect(screen.queryByText("Save expense")).toBeNull();
});

test("approval binds the reviewed fields once and never replays on another registration", async () => {
  const finish = vi.fn();
  const values = { merchant: "Cafe", amount: "12" };
  const action = approveReceipt(values, finish);
  values.amount = "13";
  const invoke = vi.fn().mockResolvedValue({ text: "Saved" });
  await Promise.all([action.start(invoke), action.start(invoke)]);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledWith({ merchant: "Cafe", amount: "12" }, expect.any(Function));
  action.cancel();
  expect(finish).toHaveBeenCalledTimes(1);
  expect(finish).toHaveBeenCalledWith("Saved");
});

test("cancellation before dispatch invalidates even an in-flight approval", async () => {
  const finish = vi.fn();
  const action = approveReceipt({}, finish);
  const invoke = vi.fn(async (_fields, current) => {
    action.cancel();
    expect(current()).toBe(false);
    return { text: "Late result" };
  });
  await action.start(invoke);
  await action.start(invoke);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(finish).toHaveBeenCalledTimes(1);
  expect(finish).toHaveBeenCalledWith(undefined);
});
