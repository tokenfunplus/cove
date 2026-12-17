// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { LocalServiceError } from "@/api/client";
import { usePhoneTransfer } from "./PhoneTransfer";

test("a lost start reply discards only the original transfer without sharing", async () => {
  const app = { id: "diary", revision: 1, generation: 1 } as BrowserApp;
  const rpc = vi.spyOn(browserApps, "rpc").mockRejectedValueOnce(new Error("lost reply"))
    .mockResolvedValueOnce(null);
  const view = renderHook(() => usePhoneTransfer(app));
  try {
    await expect(view.result.current.receive(app, new AbortController().signal)).rejects.toThrow("lost reply");
    const id = rpc.mock.calls[0]?.[2]?.id;
    expect(id).toEqual(expect.any(String));
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1]?.slice(0, 3)).toEqual([app, "health.finish", { id, receipt: 0, approved: false }]);
  } finally {
    view.unmount();
    rpc.mockRestore();
  }
});

const unavailable = new LocalServiceError({
  error: { code: "service_unavailable", message: "Disconnected", details: null, request_id: "local" },
});

test.each(["timeout", "closed"])("a stalled start is discarded on %s", async reason => {
  vi.useFakeTimers();
  const app = { id: "diary", revision: 1, generation: 1 } as BrowserApp;
  const controller = new AbortController();
  const rpc = vi.spyOn(browserApps, "rpc")
    .mockImplementationOnce((_app, _method, _params, signal) => new Promise((_, reject) => {
      signal?.addEventListener("abort", () => reject(unavailable), { once: true });
    }))
    .mockResolvedValueOnce(null);
  const view = renderHook(() => usePhoneTransfer(app));
  try {
    const receive = view.result.current.receive(app, controller.signal);
    const id = rpc.mock.calls[0]?.[2]?.id;
    expect(rpc.mock.calls[0]?.[3]).toBeDefined();
    const failed = expect(receive).rejects.toBe(unavailable);
    if (reason === "closed") controller.abort();
    else await vi.advanceTimersByTimeAsync(15_000);
    await failed;
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1]?.slice(0, 3)).toEqual([app, "health.finish", { id, receipt: 0, approved: false }]);
    expect(rpc.mock.calls[1]?.[3]?.aborted).toBe(false);
    expect(view.result.current.transferDialog).toBeUndefined();
  } finally {
    view.unmount();
    rpc.mockRestore();
    vi.useRealTimers();
  }
});

test("a lost start and discard retry only the original discard after the view closes", async () => {
  vi.useFakeTimers();
  const app = { id: "diary", revision: 2, generation: 1 } as BrowserApp;
  const rpc = vi.spyOn(browserApps, "rpc")
    .mockRejectedValueOnce(unavailable)
    .mockRejectedValueOnce(unavailable)
    .mockResolvedValueOnce(null);
  const view = renderHook(() => usePhoneTransfer(app));
  try {
    await expect(view.result.current.receive(app, new AbortController().signal)).rejects.toBe(unavailable);
    const id = rpc.mock.calls[0]?.[2]?.id;
    view.unmount();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(rpc).toHaveBeenCalledTimes(3);
    for (const call of rpc.mock.calls.slice(1)) {
      expect(call.slice(0, 3)).toEqual([app, "health.finish", { id, receipt: 0, approved: false }]);
    }
  } finally {
    rpc.mockRestore();
    vi.useRealTimers();
  }
});

test("an unreachable receiver stops discard retries at expiry", async () => {
  vi.useFakeTimers();
  const app = { id: "diary", revision: 1, generation: 1 } as BrowserApp;
  const rpc = vi.spyOn(browserApps, "rpc").mockRejectedValue(unavailable);
  const view = renderHook(() => usePhoneTransfer(app));
  try {
    await expect(view.result.current.receive(app, new AbortController().signal)).rejects.toBe(unavailable);
    await vi.advanceTimersByTimeAsync(300_000);
    const count = rpc.mock.calls.length;
    expect(count).toBeGreaterThan(2);
    expect(count).toBeLessThan(40);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(rpc).toHaveBeenCalledTimes(count);
  } finally {
    view.unmount();
    rpc.mockRestore();
    vi.useRealTimers();
  }
});

test("losing the Share response never retries an approved receipt", async () => {
  const app = { id: "diary", name: "Diary", revision: 1, generation: 1 } as BrowserApp;
  const rpc = vi.spyOn(browserApps, "rpc")
    .mockResolvedValueOnce({ code: "12345678", fingerprint: "test" })
    .mockResolvedValueOnce({ receipt: 4, fields: ["steps"], busy: false })
    .mockRejectedValueOnce(unavailable)
    .mockResolvedValueOnce(null);
  const view = renderHook(() => usePhoneTransfer(app));
  const dialog = render(null);
  try {
    let received!: Promise<unknown>;
    await act(async () => {
      received = view.result.current.receive(app, new AbortController().signal);
    });
    dialog.rerender(view.result.current.transferDialog ?? null);
    const share = dialog.getByRole("button", { name: "Share received data" }) as HTMLButtonElement;
    await waitFor(() => expect(share.disabled).toBe(false));
    const failed = expect(received).rejects.toBe(unavailable);
    fireEvent.click(share);
    await failed;
    const id = rpc.mock.calls[0]?.[2]?.id;
    expect(rpc.mock.calls.slice(2).map(call => call.slice(0, 3))).toEqual([
      [app, "health.finish", { id, receipt: 4, approved: true }],
      [app, "health.finish", { id, receipt: 0, approved: false }],
    ]);
  } finally {
    dialog.unmount();
    view.unmount();
    rpc.mockRestore();
  }
});
