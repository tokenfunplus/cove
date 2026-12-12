// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { postQuickPanelMessage, quickPanelImportEvent } from "@/lib/quick-panel";
import { useQuickPanelImport } from "./use-quick-panel-import";

vi.mock("@/lib/quick-panel", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/quick-panel")>(),
  postQuickPanelMessage: vi.fn(),
}));

const id = "d52ee42c-d8af-4ad0-aba6-84c41d5b488f";
const file = { id, text: "", fileSource: "finder", fileName: "Fixture.md", fileData: btoa("# Fixture") };

function deliver(detail: Record<string, string>) {
  const event = new CustomEvent(quickPanelImportEvent, { cancelable: true, detail });
  act(() => { window.dispatchEvent(event); });
  expect(event.defaultPrevented).toBe(true);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test("stages one Finder attachment and acknowledges it after review", () => {
  const { result } = renderHook(() => useQuickPanelImport(vi.fn()));
  deliver(file);
  deliver(file);
  expect(result.current.pending?.attachment).toEqual({
    name: file.fileName,
    data: file.fileData,
    source: "finder",
  });
  expect(postQuickPanelMessage).not.toHaveBeenCalled();
  act(() => { result.current.take(id, () => false); });
  expect(result.current.pending?.id).toBe(id);
  act(() => { result.current.take(id); });
  expect(result.current.pending).toBeUndefined();
  expect(postQuickPanelMessage).toHaveBeenCalledExactlyOnceWith({ action: "import-consumed", id });
});

test.each([
  { fileName: "../Fixture.md" },
  { fileName: "Fixture.rtf" },
  { fileData: "????" },
  { fileSource: "photo" },
])("rejects an invalid desktop attachment", change => {
  const report = vi.fn();
  const { result } = renderHook(() => useQuickPanelImport(report));
  deliver({ ...file, ...change });
  expect(result.current.pending).toBeUndefined();
  expect(report).toHaveBeenCalledOnce();
  expect(postQuickPanelMessage).toHaveBeenCalledExactlyOnceWith({ action: "import-rejected", id });
});
