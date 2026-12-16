// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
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
    expect(rpc).toHaveBeenLastCalledWith(app, "health.finish", { id, receipt: 0, approved: false });
  } finally {
    view.unmount();
    rpc.mockRestore();
  }
});
