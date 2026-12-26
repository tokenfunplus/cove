// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AttachmentSnapshot } from "@cove/api-contract";
import { replyFilename, replyPurpose } from "@/hooks/chat/use-attachment-draft";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { BatchSources, SourceDocuments } from "@/components/chat/SourceDocuments";
import { MarkdownMessage } from "@/components/chat/MarkdownMessage";
import { createWorkspaceFixture } from "@/test/workspace-fixture";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test.each([true, false])("compact history checks the saved selection before relabeling (%s)", async valid => {
  const batch = createWorkspaceFixture().completedBatch;
  const app = { name: "Planner", instance: "copy", release: "release" };
  const header = { id: "a".repeat(64), name: replyFilename, deferred: true, app_context: app } as AttachmentSnapshot;
  batch.attachments = [header];
  const client = new QueryClient();
  const fetchMock = vi.fn(async () => Response.json({
    ...header, deferred: false, sections: [],
    app_context: { ...app, description: valid ? replyPurpose : "Notes", result: { text: "Choice" } },
  }));
  vi.stubGlobal("fetch", fetchMock);
  render(<QueryClientProvider client={client}><BatchSources batch={batch} /></QueryClientProvider>);
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(fetchMock).toHaveBeenCalledOnce();
  const label = valid ? "Current selection" : replyFilename;
  expect((await screen.findByRole("button", { name: label })).title).toBe(label);
});

test("a saved screenshot is read from its batch on preview and shown as a PNG", async () => {
  const batch = createWorkspaceFixture().completedBatch;
  const id = "b".repeat(64);
  batch.attachments = [{
    id, name: "Screenshot.png", media_type: "image/png", image: { width: 1, height: 1 },
    extraction_version: "cove-png-v1", size: 68, characters: 0, sections: [],
  }];
  const bytes = atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGNo+A8AAgIBgG5WixMAAAAASUVORK5CYII=");
  const blob = new Blob([Uint8Array.from(bytes, char => char.charCodeAt(0))], { type: "application/octet-stream" });
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: async () => blob });
  vi.stubGlobal("fetch", fetchMock);
  render(<BatchSources batch={batch} />);
  expect(fetchMock).not.toHaveBeenCalled();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Screenshot.png" }));
  const image = await screen.findByRole("img", { name: "Screenshot.png" });
  expect(image.getAttribute("src")).toBe(`data:image/png;base64,${btoa(bytes)}`);
  expect(fetchMock).toHaveBeenCalledWith(`/api/generation-batches/${batch.id}/attachments/${id}`, expect.objectContaining({ redirect: "error" }));
});

test("only citations with an existing document and section open saved source text", async () => {
  const batch = createWorkspaceFixture().completedBatch;
  const id = "a".repeat(64);
  batch.attachments = [
    {
      id,
      name: "notes.md",
      media_type: "text/plain",
      size: 15,
      characters: 15,
      extraction_version: "cove-text-v1",
      sections: [
        { id: "L1", text: "First line" },
        { id: "L2", text: "Quoted line" },
      ],
    },
  ];
  render(
    <SourceDocuments batches={[batch]}>
      <MarkdownMessage
        content={`$x_i$ [Notes, line 2](cove:${id}:L2) and [Missing page](cove:${id}:P9). Code: \`[Code](cove:${id}:L1)\`.`}
      />
    </SourceDocuments>,
  );
  expect(screen.queryByRole("button", { name: "Missing page" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Code" })).toBeNull();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Notes, line 2" }));
  const dialog = screen.getByRole("dialog", { name: "notes.md" });
  expect(within(dialog).getByText("Quoted line")).toBeTruthy();
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetchMock);
  await user.click(within(dialog).getByRole("button", { name: "Download original file" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
    `/api/generation-batches/${batch.id}/attachments/${id}`,
    expect.objectContaining({ redirect: "error" }),
  ));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("deferred text is read on demand, retries safely, and aborts on close", async () => {
  const batch = createWorkspaceFixture().completedBatch;
  const id = "c".repeat(64);
  batch.attachments = [{
    id, name: "notes.md", media_type: "text/plain", size: 15, characters: 15, extraction_version: "v1",
    sections: [], deferred: true, section_ranges: [["L1", "L2"]],
  }];
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response("{}", { status: 404 }))
    .mockResolvedValueOnce(Response.json({ id, sections: [{ id: "L2", text: "Requested line" }] }))
    .mockImplementationOnce(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetchMock);
  render(<BatchSources batch={batch} />);
  expect(fetchMock).not.toHaveBeenCalled();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "notes.md" }));
  await user.click(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Requested line")).toBeTruthy();
  expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/generation-batches/" + batch.id + "/attachments/" + id + "/snapshot");
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "notes.md" }));
  await screen.findByText("Loading source text…");
  await user.keyboard("{Escape}");
  expect(fetchMock.mock.calls[2]?.[1].signal.aborted).toBe(true);
});
