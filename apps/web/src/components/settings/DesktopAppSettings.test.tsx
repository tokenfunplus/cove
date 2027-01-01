// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { setupControlTests } from "@/test/control-helpers";
import { desktopConnections, pairDesktopApp, revokeDesktopApp, type DesktopConnection } from "@/api/desktop-connections";
import { DesktopAppSettings } from "./DesktopAppSettings";

vi.mock("@/api/desktop-connections", () => ({
  desktopConnections: vi.fn(), pairDesktopApp: vi.fn(), revokeDesktopApp: vi.fn(),
}));

setupControlTests();
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

test("the desktop code disappears on pairing and the user can revoke a single connection", async () => {
  const user = userEvent.setup();
  const item = { id: "a", label: "Draft", expires_at: new Date(Date.now() + 300000).toISOString(), pending: true };
  vi.mocked(desktopConnections).mockResolvedValue([]);
  vi.mocked(pairDesktopApp).mockImplementation(async () => {
    vi.mocked(desktopConnections).mockResolvedValue([item]);
    return { connection: item, code: "example-code" };
  });
  vi.mocked(revokeDesktopApp).mockImplementation(async () => {
    vi.mocked(desktopConnections).mockResolvedValue([]);
  });
  render(<DesktopAppSettings />);
  const create = screen.getByRole("button", { name: "Create desktop code" });
  expect(create).toHaveProperty("disabled", true);
  await user.type(screen.getByLabelText("Connection name"), " Draft ");
  await user.click(create);
  expect(pairDesktopApp).toHaveBeenCalledWith("Draft", []);
  expect(await screen.findByText("Local chat")).toBeTruthy();
  expect(await screen.findByLabelText("Desktop pairing code")).toHaveProperty("value", "example-code");
  await user.click(screen.getByRole("button", { name: "Copy desktop code" }));
  expect(await navigator.clipboard.readText()).toBe("example-code");
  vi.mocked(desktopConnections).mockResolvedValue([{ ...item, pending: false }]);
  await user.click(screen.getByRole("button", { name: "Refresh connections" }));
  await screen.findByText("Desktop app connected.");
  expect(screen.queryByLabelText("Desktop pairing code")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Revoke Draft" }));
  expect(revokeDesktopApp).toHaveBeenCalledWith("a");
  await waitFor(() => expect(screen.queryByText("Draft")).toBeNull());
});

test("tools are independent, shown per grant and cleared for the next app", async () => {
  const user = userEvent.setup();
  const expires_at = new Date(Date.now() + 300000).toISOString();
  const other: DesktopConnection = { id: "a", label: "Reader", expires_at, pending: false, capabilities: ["search", "image"] };
  const draft: DesktopConnection = {
    id: "b", label: "Draft", expires_at, pending: true,
    capabilities: ["ocr", "transcribe", "speech", "vision", "timing"],
  };
  vi.mocked(desktopConnections).mockResolvedValue([other]);
  vi.mocked(pairDesktopApp).mockImplementation(async () => {
    vi.mocked(desktopConnections).mockResolvedValue([other, draft]);
    return { connection: draft, code: "new-code" };
  });
  render(<DesktopAppSettings />);
  await screen.findByText("Local chat · Document search · Image generation");
  const unchecked = () => {
    expect(screen.getAllByRole("checkbox", { checked: false })).toHaveLength(7);
    expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0);
  };
  unchecked();
  await user.click(screen.getByRole("checkbox", { name: "Text recognition (OCR)" }));
  await user.click(screen.getByRole("checkbox", { name: "Audio transcription" }));
  await user.click(screen.getByRole("checkbox", { name: "Local voice synthesis" }));
  await user.click(screen.getByRole("checkbox", { name: "Local image understanding" }));
  await user.click(screen.getByRole("checkbox", { name: "On-device word timing (installed languages)" }));
  const search = screen.getByRole("checkbox", { name: "Document search" });
  await user.click(search);
  await user.click(search);
  await user.type(screen.getByLabelText("Connection name"), "Draft");
  await user.click(screen.getByRole("button", { name: "Create desktop code" }));
  expect(pairDesktopApp).toHaveBeenCalledWith("Draft", ["ocr", "transcribe", "speech", "vision", "timing"]);
  await screen.findByText(
    "Local chat · Text recognition (OCR) · Audio transcription · Local voice synthesis · Local image understanding · On-device word timing (installed languages)",
  );
  vi.mocked(desktopConnections).mockResolvedValue([other, { ...draft, pending: false }]);
  await user.click(screen.getByRole("button", { name: "Refresh connections" }));
  await screen.findByText("Desktop app connected.");
  unchecked();
  expect(screen.getByLabelText("Connection name")).toHaveProperty("value", "");
  expect(screen.getByText("Local chat · Document search · Image generation")).toBeTruthy();
});

test("an unsuccessful revoke keeps the connection available for retry", async () => {
  vi.mocked(desktopConnections).mockResolvedValue([
    { id: "b", label: "Test", pending: false, expires_at: new Date().toISOString() },
  ]);
  vi.mocked(revokeDesktopApp).mockRejectedValue(new Error("unavailable"));
  render(<DesktopAppSettings />);
  fireEvent.click(await screen.findByRole("button", { name: "Revoke Test" }));
  await screen.findByText("Could not revoke access. Try again.");
  expect(screen.getByRole("button", { name: "Revoke Test" })).toHaveProperty("disabled", false);
});

async function showPendingCode(lifetime = 300000) {
  vi.useFakeTimers();
  const item = { id: "app", label: "Draft", expires_at: new Date(Date.now() + lifetime).toISOString(), pending: true };
  vi.mocked(desktopConnections).mockResolvedValue([]);
  vi.mocked(pairDesktopApp).mockImplementation(async () => {
    vi.mocked(desktopConnections).mockResolvedValue([item]);
    return { connection: item, code: "example-code" };
  });
  await act(async () => { render(<DesktopAppSettings />); });
  fireEvent.change(screen.getByLabelText("Connection name"), { target: { value: "Draft" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create desktop code" })); });
  expect(screen.getByLabelText("Desktop pairing code")).toBeTruthy();
  return item;
}

test("pending polling backs off after errors and detects confirmation without a manual refresh", async () => {
  const item = await showPendingCode();
  vi.mocked(desktopConnections).mockClear()
    .mockRejectedValueOnce(new Error("offline"))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue([{ ...item, pending: false }]);
  await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
  expect(screen.getByText("Could not load desktop connections.")).toBeTruthy();
  expect(desktopConnections).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(7999); });
  expect(desktopConnections).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(screen.queryByText("Could not load desktop connections.")).toBeNull();
  expect(screen.queryByLabelText("Desktop pairing code")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("Desktop app connected.");
});

test("clipboard instructions disappear when the code expires", async () => {
  await showPendingCode(1000);
  vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copy desktop code" })); });
  expect(screen.getByRole("status").textContent).toBe("Select and copy the code.");
  vi.mocked(desktopConnections).mockResolvedValue([]);
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(screen.queryByLabelText("Desktop pairing code")).toBeNull();
  expect(screen.queryByText("Select and copy the code.")).toBeNull();
});

test("a late clipboard result cannot replace confirmation feedback", async () => {
  const item = await showPendingCode();
  let finish!: () => void;
  const copied = new Promise<void>(resolve => { finish = resolve; });
  vi.stubGlobal("navigator", { clipboard: { writeText: () => copied } });
  fireEvent.click(screen.getByRole("button", { name: "Copy desktop code" }));
  vi.mocked(desktopConnections).mockResolvedValue([{ ...item, pending: false }]);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(screen.getByRole("status").textContent).toBe("Desktop app connected.");
  await act(async () => { finish(); });
  expect(screen.getByRole("status").textContent).toBe("Desktop app connected.");
});

test("redemption hides the single-use code while the app confirms its connection", async () => {
  const item = await showPendingCode();
  vi.mocked(desktopConnections).mockResolvedValue([{
    ...item, awaiting_confirmation: true, expires_at: new Date(Date.now() + 30000).toISOString(),
  }]);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(screen.queryByLabelText("Desktop pairing code")).toBeNull();
  expect(screen.queryByRole("button", { name: "Copy desktop code" })).toBeNull();
  expect(screen.getByText(/Awaiting confirmation/)).toBeTruthy();
  expect(screen.queryByText("Desktop app connected.")).toBeNull();
  vi.mocked(desktopConnections).mockResolvedValue([{ ...item, pending: false }]);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(screen.getByRole("status").textContent).toBe("Desktop app connected.");
});

test("a client that pairs and disconnects between polls does not report a pairing failure", async () => {
  await showPendingCode();
  vi.mocked(desktopConnections).mockResolvedValue([]);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(screen.queryByLabelText("Desktop pairing code")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("This pairing code is no longer active.");
});

test("a short-lived connected client disappears on the next follow-up", async () => {
  const item = await showPendingCode();
  vi.mocked(desktopConnections).mockResolvedValue([{ ...item, pending: false }]);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(screen.getByRole("status").textContent).toBe("Desktop app connected.");
  vi.mocked(desktopConnections).mockResolvedValue([]);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(screen.queryByText("Draft")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("Desktop app disconnected.");
});

test("reopened settings refresh at the next expiry to free a slot after polling stops", async () => {
  vi.useFakeTimers();
  const expires_at = new Date(Date.now() + 3600000).toISOString();
  const clients = Array.from({ length: 7 }, (_, i) => ({ id: String(i), label: "Test " + i, pending: false, expires_at }));
  const pending = { id: "pending", label: "Reader", pending: true, expires_at: new Date(Date.now() + 60000).toISOString() };
  vi.mocked(desktopConnections).mockResolvedValue([...clients, pending]);
  await act(async () => { render(<DesktopAppSettings />); });
  fireEvent.change(screen.getByLabelText("Connection name"), { target: { value: "Draft" } });
  const create = screen.getByRole("button", { name: "Create desktop code" });
  await act(async () => { await vi.advanceTimersByTimeAsync(59000); });
  expect(create).toHaveProperty("disabled", true);
  vi.mocked(desktopConnections).mockClear().mockResolvedValue(clients);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(desktopConnections).toHaveBeenCalledOnce();
  expect(screen.queryByText("Reader")).toBeNull();
  expect(create).toHaveProperty("disabled", false);
});

test("an entry that expires in transit on the last follow-up gets one delayed recheck", async () => {
  vi.useFakeTimers();
  const items = [{ id: "a", label: "Reader", pending: true, expires_at: new Date(Date.now() + 31000).toISOString() }];
  vi.mocked(desktopConnections).mockResolvedValue(items);
  await act(async () => { render(<DesktopAppSettings />); });
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
  let finish!: (items: DesktopConnection[]) => void;
  const delayed = new Promise<DesktopConnection[]>(resolve => { finish = resolve; });
  vi.mocked(desktopConnections).mockReturnValueOnce(delayed).mockResolvedValue([]);
  await act(async () => { await vi.advanceTimersByTimeAsync(22000); });
  await act(async () => { finish(items); });
  vi.mocked(desktopConnections).mockClear();
  await act(async () => { await vi.advanceTimersByTimeAsync(1999); });
  expect(desktopConnections).not.toHaveBeenCalled();
  expect(screen.getByText("Reader")).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(desktopConnections).toHaveBeenCalledOnce();
  expect(screen.queryByText("Reader")).toBeNull();
});

test("active connections stop polling and refresh on focus to release the last slot", async () => {
  vi.useFakeTimers();
  const expires_at = new Date(Date.now() + 3600000).toISOString();
  const clients = Array.from({ length: 8 }, (_, i) => ({ id: String(i), label: "Test " + i, pending: false, expires_at }));
  vi.mocked(desktopConnections).mockResolvedValue(clients);
  await act(async () => { render(<DesktopAppSettings />); });
  fireEvent.change(screen.getByLabelText("Connection name"), { target: { value: "Draft" } });
  const create = screen.getByRole("button", { name: "Create desktop code" });
  expect(create).toHaveProperty("disabled", true);
  await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
  vi.mocked(desktopConnections).mockClear().mockResolvedValue(clients.slice(1));
  await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
  expect(desktopConnections).not.toHaveBeenCalled();
  await act(async () => { fireEvent(window, new Event("focus")); });
  expect(screen.queryByText("Test 0")).toBeNull();
  expect(create).toHaveProperty("disabled", false);
});
