// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScreenshotAnalysisDialog } from "./ScreenshotAnalysisDialog";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function present(postMessage: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("webkit", { messageHandlers: { coveQuickPanel: { postMessage } } });
  return render(<ScreenshotAnalysisDialog imagePNG="c2NyZWVuc2hvdA==" onClose={vi.fn()} />);
}

function reply(result: Record<string, unknown>) {
  fireEvent(window, new CustomEvent("cove-screenshot-analysis", { detail: result }));
}

describe("Screenshot analysis", () => {
  it("edits recognized cells and saves reviewed values as spreadsheet-safe CSV", () => {
    vi.useFakeTimers();
    const postMessage = vi.fn();
    present(postMessage);
    fireEvent.click(screen.getByRole("button", { name: "Extract table" }));
    const request = postMessage.mock.calls[0][0];
    expect(request).toMatchObject({ action: "analyze-screenshot", operation: "table" });
    reply({ id: "stale", kind: "table", rows: [["Wrong"]] });
    expect(screen.queryByRole("table")).toBeNull();
    reply({ id: request.id, kind: "table", rows: [
      ["Name", "Cost"], ["Old", "=1+2"], ["Other", "-10.50"], ["Exponent", "-1e3"],
      ["Decimal", "-.5"], ["Positive", "+5"], ["Expression", "-1+2"],
    ] });
    fireEvent.change(screen.getByRole("textbox", { name: "Row 2, column 1" }), { target: { value: 'New, "label"' } });
    fireEvent.click(screen.getByRole("button", { name: "Save CSV" }));
    expect(postMessage.mock.calls[1][0]).toMatchObject({
      action: "save-screenshot-csv",
      csv: '"Name","Cost"\r\n"New, ""label""","\'=1+2"\r\n"Other","-10.50"\r\n' +
        '"Exponent","-1e3"\r\n"Decimal","-.5"\r\n"Positive","+5"\r\n"Expression","\'-1+2"\r\n',
    });
    act(() => vi.advanceTimersByTime(181_000));
    expect(screen.getByRole("status").textContent).toBe("Choose where to save the CSV.");
    reply({ id: postMessage.mock.calls[1][0].id, kind: "saved" });
    expect(screen.getByRole("status").textContent).toBe("CSV saved.");
  });

  it("outlines a confirmed label, clears it for ambiguous results, and cancels an active request when closed", () => {
    const postMessage = vi.fn();
    const { unmount } = present(postMessage);
    const image = screen.getByRole("img", { name: "Screenshot to analyze" });
    Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 2000 } });
    fireEvent.load(image);
    fireEvent.change(screen.getByRole("textbox", { name: "Text to locate" }), { target: { value: "Proxy" } });
    fireEvent.click(screen.getByRole("button", { name: "Locate text" }));
    const request = postMessage.mock.calls[0][0];
    expect(request).toMatchObject({ action: "analyze-screenshot", operation: "locate", label: "Proxy" });
    reply({ id: request.id, kind: "location", label: "Proxy", rect: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } });
    expect(screen.getByRole("status").textContent).toContain("inside the outline");
    expect(image.nextElementSibling?.getAttribute("style")).toContain("left: 10%");
    fireEvent.click(screen.getByRole("button", { name: "Locate text" }));
    reply({ id: postMessage.mock.calls[1][0].id, kind: "error", message: "This label appears in more than one place." });
    expect(screen.getByRole("status").textContent).toContain("more than one place");
    fireEvent.click(screen.getByRole("button", { name: "Locate text" }));
    const lastID = postMessage.mock.calls[2][0].id;
    unmount();
    expect(postMessage).toHaveBeenLastCalledWith({ action: "cancel-screenshot-analysis", id: lastID });
  });
});
