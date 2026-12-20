// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { deliverySummary } from "@/lib/chat/delivery";
import type { Connection } from "@/lib/provider-presets";
import { DeliveryTarget } from "./DeliveryTarget";

const server: Connection = {
  id: "server",
  kind: "openai_compatible",
  name: "Test provider",
  endpoint: "http://localhost:11434/v1",
};
const external: Connection = {
  ...server,
  id: "external",
  name: "Cloud provider",
  endpoint: "https://example.test/v1",
};
const local: Connection = {
  id: "local",
  kind: "local",
  name: "Local",
  endpoint: "",
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(profiles: Connection[], disabled = false) {
  const onChooseModel = vi.fn();
  const onSend = vi.fn(event => event.preventDefault());
  const delivery = deliverySummary(
    profiles.map(({ id }, i) => ({ providerId: id, modelId: "long-recipient-model-" + i })),
    [...new Set(profiles)],
  );
  render(
    <form onSubmit={onSend}>
      <DeliveryTarget delivery={delivery} notice="Review before sending" retrieved={false}
        compact={false} narrow disabled={disabled} onChooseModel={onChooseModel} />
    </form>,
  );
  return { onChooseModel, onSend, trigger: screen.getByRole("button", { name: /View recipients/ }) };
}

test("narrow recipients show the local server boundary and expand to ordered model names without sending", async () => {
  const user = userEvent.setup();
  const { trigger, onChooseModel, onSend } = mount([server, server]);
  expect(trigger.textContent).toBe("Local server · 2 models");
  await user.click(trigger);
  const popup = await screen.findByRole("dialog", { name: "Message recipients" });
  const names = within(popup).getAllByRole("listitem");
  expect(names[0].textContent).toContain("long-recipient-model-0");
  expect(names[1].textContent).toContain("long-recipient-model-1");
  expect(names[1].textContent).toContain("Test provider (local server)");
  expect(within(popup).getByText("Review before sending")).toBeTruthy();
  expect(onChooseModel).not.toHaveBeenCalled();
  await user.click(within(popup).getByRole("button", { name: "Change answer models" }));
  expect(onChooseModel).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(onSend).not.toHaveBeenCalled();
});

test("a mixed selection keeps external delivery visible and allows inspection while changes are blocked", async () => {
  const user = userEvent.setup();
  const { trigger, onChooseModel, onSend } = mount([local, external], true);
  expect(trigger.textContent).toBe("External + On this Mac");
  trigger.focus();
  await user.keyboard("{Enter}");
  const popup = await screen.findByRole("dialog", { name: "Message recipients" });
  expect(within(popup).getByText("Cloud provider")).toBeTruthy();
  expect(within(popup).getByRole<HTMLButtonElement>("button", { name: "Change answer models" }).disabled).toBe(true);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(onChooseModel).not.toHaveBeenCalled();
  expect(onSend).not.toHaveBeenCalled();
});

test("an external recipient is announced even if its name suggests local processing", () => {
  const { trigger } = mount([{ ...external, name: "Local team" }]);
  expect(trigger.textContent).toBe("External · Local team");
  expect(trigger.getAttribute("aria-label")).toContain("External · Local team");
});
