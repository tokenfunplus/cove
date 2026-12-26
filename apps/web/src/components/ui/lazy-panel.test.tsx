// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { lazyPanel } from "./lazy-panel";

afterEach(cleanup);

test("panels share an import, render the latest props and reopen without a loading frame", async () => {
  function Tool({ title }: { title: string }) {
    return <p>{title}</p>;
  }
  let resolve!: (component: typeof Tool) => void;
  const load = vi.fn(() => new Promise<typeof Tool>(done => { resolve = done; }));
  const Panel = lazyPanel("tool", load);
  expect(load).not.toHaveBeenCalled();
  const view = render(<><Panel title="old" /><Panel title="other" /></>);
  expect(screen.getAllByRole("status")).toHaveLength(2);
  expect(load).toHaveBeenCalledTimes(1);
  view.rerender(<><Panel title="latest" /></>);
  await act(async () => resolve(Tool));
  expect(screen.getByText("latest")).toBeDefined();
  expect(screen.queryByText("other")).toBeNull();
  view.unmount();
  render(<Panel title="another" />);
  expect(screen.getByText("another")).toBeDefined();
  expect(load).toHaveBeenCalledTimes(1);
});

test("a failed panel can be dismissed or retried without reloading the draft", async () => {
  const close = vi.fn();
  const load = vi.fn(async () => () => <p>Ready</p>).mockRejectedValueOnce(new Error("gone"));
  const Panel = lazyPanel("tool", load, close);
  const user = userEvent.setup();
  render(<><input aria-label="draft" defaultValue="unsent" /><Panel /></>);
  expect((await screen.findByRole("alert")).textContent).toContain("tool");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(close).toHaveBeenCalledOnce();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Ready")).toBeDefined();
  expect(screen.getByDisplayValue("unsent")).toBeDefined();
  expect(load).toHaveBeenCalledTimes(2);
});

test("controlled dialogs defer loading and keep local edits across reopening", async () => {
  function Dialog({ open }: { open: boolean }) {
    return <input aria-label="draft" hidden={!open} />;
  }
  const load = vi.fn(async () => Dialog);
  const Panel = lazyPanel("dialog", load);
  const view = render(<Panel open={false} />);
  expect(load).not.toHaveBeenCalled();
  view.rerender(<Panel open />);
  const draft = await screen.findByRole("textbox");
  await userEvent.type(draft, "editing");
  view.rerender(<Panel open={false} />);
  expect(screen.queryByRole("textbox")).toBeNull();
  view.rerender(<Panel open />);
  expect(screen.getByDisplayValue("editing")).toBe(draft);
  expect(load).toHaveBeenCalledOnce();
});

test("preload shares work and a failed speculative load leaves the next open usable", async () => {
  const Tool = () => <p>Ready</p>;
  const load = vi.fn(async () => Tool).mockRejectedValueOnce(new Error("offline"));
  const Panel = lazyPanel("tool", load);
  await Promise.all([Panel.preload(), Panel.preload()]);
  expect(load).toHaveBeenCalledOnce();
  await Panel.preload();
  render(<Panel />);
  expect(screen.getByText("Ready")).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(2);
});

test.each([false, true])("Escape dismisses the first keyboard open and restores focus (failed %s)", async failed => {
  const user = userEvent.setup();
  const close = vi.fn();
  const Panel = lazyPanel("prompt editor", () => failed
    ? Promise.reject(new Error("Offline")) : new Promise<never>(() => {}), close);
  const view = render(<button>Edit and resend</button>);
  const trigger = screen.getByRole("button");
  trigger.focus();
  view.rerender(<><button>Edit and resend</button><Panel /></>);
  if (failed) await screen.findByRole("alert");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
  await user.keyboard("{Escape}");
  expect(close).toHaveBeenCalledOnce();
  view.rerender(<button>Edit and resend</button>);
  expect(document.activeElement).toBe(trigger);
});

test.each(["Escape", "Cancel"])("controlled close restores focus on %s", async method => {
  const user = userEvent.setup();
  const close = vi.fn();
  const Panel = lazyPanel<{ open: boolean }>("tool", () => new Promise<never>(() => {}), close);
  const view = render(<><button>Open</button><Panel open={false} /></>);
  const trigger = screen.getByRole("button");
  trigger.focus();
  view.rerender(<><button>Open</button><Panel open /></>);
  const cancel = screen.getByRole("button", { name: "Cancel" });
  expect(document.activeElement).toBe(cancel);
  if (method === "Escape") await user.keyboard("{Escape}");
  else await user.click(cancel);
  expect(close).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(trigger);
  view.rerender(<><button>Open</button><Panel open={false} /></>);
  expect(document.activeElement).toBe(trigger);
});

test("keyboard retry retains focus on Cancel and Escape dismisses only the notice", async () => {
  const close = vi.fn();
  const parent = vi.fn();
  const user = userEvent.setup();
  const Panel = lazyPanel("tool", vi.fn(() => new Promise<never>(() => {})).mockRejectedValueOnce(new Error("offline")), close);
  render(<div onKeyDown={event => { if (event.key === "Escape") parent(); }}><Panel /></div>);
  const retry = await screen.findByRole("button", { name: "Try again" });
  retry.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("status").getAttribute("aria-atomic")).toBe("true");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
  await user.keyboard("{Escape}");
  expect(close).toHaveBeenCalledOnce();
  expect(parent).not.toHaveBeenCalled();
});
