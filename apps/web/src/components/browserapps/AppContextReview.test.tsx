// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { AppContextReview } from "./AppContextReview";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const app = {
  id: "copy",
  generation: 1,
  name: "Notes",
  grants: ["chat.attach"],
  assistantGuide: "Saved notes are reference material.",
  manifest: {
    description: "A notebook",
    assistant: {
      guide: "agent.md",
      contextAction: "notes.list",
      fields: [{ name: "text", description: "The saved note" }],
    },
  },
} as BrowserApp;

test("review runs only on request and attaches only selected records", async () => {
  const result = {
    items: [
      { label: "One", content: "Selected record" },
      { label: "Two", content: "Private unselected record" },
    ],
  };
  const invoke = vi.fn().mockResolvedValue(result),
    attach = vi.fn(),
    close = vi.fn();
  const prepare = vi
    .spyOn(browserApps, "context")
    .mockImplementation(
      async (_app, result) =>
        ({ format: "cove.app-context/1", result }) as never,
    );
  render(
    <AppContextReview
      app={app}
      registered={["notes.list"]}
      invoke={invoke}
      attach={attach}
      close={close}
    />,
  );
  expect(invoke).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "Load records for review" }),
  );
  await screen.findByText("Private unselected record");
  expect(
    screen
      .getAllByRole("checkbox")
      .every((box) => box.getAttribute("aria-checked") === "false"),
  ).toBe(true);
  fireEvent.click(screen.getAllByRole("checkbox")[0]);
  fireEvent.click(
    screen.getByRole("button", { name: "Attach 1 selected record" }),
  );
  await waitFor(() => expect(attach).toHaveBeenCalled());
  expect(prepare).toHaveBeenCalledWith(app, { items: [result.items[0]] });
  expect(JSON.stringify(attach.mock.calls)).not.toContain(
    "Private unselected record",
  );
  expect(close).toHaveBeenCalledTimes(1);
});

test("failed destination keeps review and selected context for correction", async () => {
  vi.spyOn(browserApps, "context").mockResolvedValue({
    result: { text: "" },
  } as never);
  const close = vi.fn();
  render(
    <AppContextReview
      app={app}
      registered={[]}
      invoke={vi.fn()}
      attach={() => {
        throw new Error("Destination changed");
      }}
      close={close}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Attach App guide" }));
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "Destination changed",
  );
  expect(close).not.toHaveBeenCalled();
});
