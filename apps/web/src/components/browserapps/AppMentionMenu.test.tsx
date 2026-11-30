// @vitest-environment jsdom
import { useRef, type KeyboardEvent } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { AppMentionMenu } from "./AppMentionMenu";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
test("mention suggestions are bounded and support keyboard selection and dismissal", async () => {
  const apps = Array.from({ length: 7 }, (_, i) => ({
    id: String(i),
    name: "App " + i,
    enabled: true,
    manifest: { name: "Notes", publisher: "author" },
  })) as BrowserApp[];
  vi.spyOn(browserApps, "list").mockResolvedValue({ enabled: true, apps });
  const choose = vi.fn(),
    dismiss = vi.fn();
  function Composer() {
    const keyboard = useRef<
      ((event: KeyboardEvent<HTMLTextAreaElement>) => boolean) | null
    >(null);
    const anchor = useRef<HTMLTextAreaElement>(null);
    return (
      <div data-testid="composer">
        <textarea
          ref={anchor}
          aria-label="Question"
          onKeyDown={(event) => keyboard.current?.(event)}
        />
        <AppMentionMenu
          query=""
          id="apps"
          choose={choose}
          dismiss={dismiss}
          keyboard={keyboard}
          anchor={anchor}
        />
      </div>
    );
  }
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false, gcTime: 0 } },
        })
      }
    >
      <Composer />
    </QueryClientProvider>,
  );
  screen.getByLabelText("Question").focus();
  expect(await screen.findAllByRole("option")).toHaveLength(5);
  expect(
    screen.getByTestId("composer").contains(screen.getByRole("listbox")),
  ).toBe(false);
  expect(document.activeElement).toBe(screen.getByLabelText("Question"));
  fireEvent.pointerDown(screen.getByLabelText("Question"));
  expect(dismiss).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByLabelText("Question"), { key: "ArrowDown" });
  fireEvent.keyDown(screen.getByLabelText("Question"), { key: "Enter" });
  expect(choose).toHaveBeenCalledWith(apps[1]);
  fireEvent.keyDown(screen.getByLabelText("Question"), { key: "Escape" });
  expect(dismiss).toHaveBeenCalledOnce();
});
