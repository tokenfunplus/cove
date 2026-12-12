// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { BrowserApp } from "@/api/browser-apps";
import { AppLibraryCard } from "./AppLibraryCard";

afterEach(cleanup);

test("The card keeps approvals and unsaved results visible alongside an update failure", () => {
  const app: BrowserApp = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Notes",
    releaseId: "release",
    generation: 2,
    revision: 1,
    enabled: true,
    cloudEnabled: false,
    grants: [],
    manifest: {
      format: "cove.browser-app/1", publisher: "test", app: "notes",
      name: "Notes", version: "2.0.0", entry: "index.html", capabilities: [],
    },
  };
  render(<AppLibraryCard
    app={app}
    status={{ approval: true, failed: true, pendingUpgrade: true, running: true, waiting: 1, background: 0 }}
    pinned={false} target={false} updateFailed={false}
    pin={vi.fn()} open={vi.fn()} remember={vi.fn()} show={vi.fn()} error={vi.fn()}
    dragStart={vi.fn()} dragOver={vi.fn()} dragEnd={vi.fn()} drop={vi.fn()}
  />);
  expect(screen.getByRole("button", { name: "Waiting for approval" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Waiting to save" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Update failed" })).toBeTruthy();
});
