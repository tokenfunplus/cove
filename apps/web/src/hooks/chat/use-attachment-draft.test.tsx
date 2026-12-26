// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { AppReference, AttachmentSnapshot } from "@cove/api-contract";
import * as api from "@/api";
import { useAttachmentDraft } from "./use-attachment-draft";

const preview = vi.hoisted(() => vi.fn());
vi.mock("@/api/hooks/useGenerations", () => ({ usePreviewAttachment: () => ({ mutateAsync: preview }) }));
vi.mock("@/api", async importOriginal => ({ ...await importOriginal<typeof import("@/api")>(), prepareWebSource: vi.fn(), releaseWebSource: vi.fn() }));
const snapshot: AttachmentSnapshot = { id: "a".repeat(64), name: "Evidence", media_type: "text/plain", extraction_version: "v1", characters: 8, size: 8, sections: [{ id: "L1", text: "Evidence" }] };
const appReference: AppReference = {
  format: "cove.app-context/1",
  instance: "12345678-1234-1234-1234-123456789abc",
  release: "a".repeat(48),
  name: "Notes",
  publisher: "personal",
  app: "notes",
  version: "1.0.0",
  capturedAt: "2026-11-30T00:00:00Z",
  result: { text: "Selected" },
};

afterEach(() => { cleanup(); vi.useRealTimers(); vi.resetAllMocks(); });

test("local-only preparation rejects retained webpage callbacks without a request",async()=>{
  const {result,rerender}=renderHook(({local})=>useAttachmentDraft("chat",local),{initialProps:{local:false}});
  const retained=result.current.addWebSource;
  rerender({local:true});
  await act(()=>retained("https://example.com"));
  expect(api.prepareWebSource).not.toHaveBeenCalled();
  expect(result.current.attachments).toEqual([]);
  expect(result.current.selectionError).toContain("Only on this Mac");
});

test("enabling local-only preparation aborts a pending webpage and rejects a late token",async()=>{
  let complete!:(source:{source_token:string;snapshot:AttachmentSnapshot})=>void;
  vi.mocked(api.prepareWebSource).mockReturnValue(new Promise(resolve=>{complete=resolve;}));
  vi.mocked(api.releaseWebSource).mockResolvedValue(undefined);
  const {result,rerender}=renderHook(({local})=>useAttachmentDraft("chat",local),{initialProps:{local:false}});
  let pending!:Promise<void>;
  act(()=>{pending=result.current.addWebSource("https://example.com");});
  rerender({local:true});
  expect(vi.mocked(api.prepareWebSource).mock.calls[0][1].aborted).toBe(true);
  await act(async()=>{complete({source_token:"late-web-token",snapshot});await pending;});
  expect(result.current.attachments[0].webSourceToken).toBeUndefined();
  expect(result.current.attachments[0].error).toContain("Only on this Mac");
  expect(api.releaseWebSource).toHaveBeenCalledWith("late-web-token");
});

test("a source callback retained by the previous conversation cannot modify the new draft", () => {
  vi.mocked(api.releaseWebSource).mockResolvedValue(undefined);
  const {result,rerender} = renderHook(({id}) => useAttachmentDraft(id), {initialProps:{id:"chat-one"}});
  const previousDraft = result.current.addRetrievedSources;
  rerender({id:"chat-two"});
  act(() => expect(previousDraft([{source_token:"old-chat-source",snapshot}])).toBe(false));
  expect(result.current.attachments).toEqual([]);
  expect(result.current.selectionError).toBeUndefined();
  expect(api.releaseWebSource).toHaveBeenCalledWith("old-chat-source");
});

test("retrieved sections retain their source token and reject a duplicate draft source",()=>{
  vi.mocked(api.releaseWebSource).mockResolvedValue(undefined);
  const {result}=renderHook(()=>useAttachmentDraft("chat-1"));
  const local={...snapshot,retrieval:{model_id:"bge-small-zh",model_sha256:"b".repeat(64),index_version:"fixture"}};
  act(()=>{expect(result.current.addRetrievedSources([{source_token:"local-source",snapshot:local}])).toBe(true);});
  expect(result.current.attachments[0].snapshot?.retrieval?.model_id).toBe("bge-small-zh");
  act(()=>{expect(result.current.addRetrievedSources([{source_token:"duplicate",snapshot:local}])).toBe(false);});
  expect(api.releaseWebSource).toHaveBeenCalledWith("duplicate");expect(result.current.attachments).toHaveLength(1);
});

test("prepared webpages expire visibly and restored submissions cannot reuse expired tokens", async () => {
  vi.useFakeTimers();
  vi.mocked(api.releaseWebSource).mockResolvedValue(undefined);
  vi.mocked(api.prepareWebSource).mockResolvedValue({ source_token: "synthetic-token", snapshot, expires_at: new Date(Date.now() + 60_000).toISOString() });
  const { result } = renderHook(() => useAttachmentDraft("chat-1"));
  await act(() => result.current.addWebSource("https://example.com"));
  expect(result.current.invalid).toBe(false);
  const original = result.current.attachments;
  act(() => vi.advanceTimersByTime(60_000));
  expect(result.current.invalid).toBe(true);
  expect(result.current.attachments[0].error).toContain("Remove it and read the webpage again");
  act(() => result.current.clearAttachments(false));
  act(() => result.current.restoreAttachments(original));
  expect(result.current.invalid).toBe(true);
  act(() => result.current.removeAttachment(original[0].key));
  expect(result.current.invalid).toBe(false);
  expect(result.current.attachments).toEqual([]);
});

test("submission rechecks expiry when background timers have not run, while file previews remain valid", async () => {
  vi.useFakeTimers();
  vi.mocked(api.releaseWebSource).mockResolvedValue(undefined);
  const { result } = renderHook(() => useAttachmentDraft("chat-1"));
  const expiresAt = Date.now() + 60_000;
  act(() => result.current.restoreAttachments([
    { key: "file", name: "notes.txt", snapshot, input: { name: "notes.txt", data: "RXZpZGVuY2U=" } },
    { key: "web", name: "Page", snapshot, webSourceToken: "synthetic-token", expiresAt },
  ]));
  vi.setSystemTime(expiresAt);
  act(() => { expect(result.current.validateAttachments()).toBe(false); });
  expect(result.current.attachments[0].error).toBeUndefined();
  expect(result.current.attachments[1].error).toContain("expired");
  act(() => result.current.removeAttachment("web"));
  expect(result.current.validateAttachments()).toBe(true);
  expect(result.current.attachments[0].input?.name).toBe("notes.txt");
});

 test("a retained retrieval callback checks the file snapshot that finished afterward",async()=>{
  let finish!:(value:AttachmentSnapshot)=>void;preview.mockReturnValue(new Promise(resolve=>{finish=resolve;}));vi.mocked(api.releaseWebSource).mockResolvedValue(undefined);
  const {result}=renderHook(()=>useAttachmentDraft("chat"));let pending!:Promise<void>;
  act(()=>{pending=result.current.addAttachments([new File(["Evidence"],"notes.txt")]);});
  await waitFor(()=>expect(preview).toHaveBeenCalled());const retained=result.current.addRetrievedSources;
  await act(async()=>{finish(snapshot);await pending;});
  act(()=>{expect(retained([{source_token:"retrieved-duplicate",snapshot}])).toBe(false);});
  expect(result.current.attachments).toHaveLength(1);expect(result.current.attachments[0].input).toBeTruthy();expect(api.releaseWebSource).toHaveBeenCalledWith("retrieved-duplicate");
 });


test("App context is pending until prepared and cannot follow a changed conversation", async () => {
  let finish!: (value: AttachmentSnapshot) => void;
  preview.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const {result,rerender}=renderHook(({id})=>useAttachmentDraft(id),{initialProps:{id:"first"}});
  let pending!:Promise<void>;
  act(()=>{pending=result.current.addAppContext(appReference);});
  expect(result.current.attachments).toHaveLength(1);
  expect(result.current.invalid).toBe(true);
  const rejected=expect(pending).rejects.toThrow("destination changed");
  rerender({id:"second"});
  await act(async()=>{finish(snapshot);await rejected;});
  expect(result.current.attachments).toEqual([]);
  expect(result.current.invalid).toBe(false);
});

test("removing a pending App source cannot revive it after preparation", async () => {
  let finish!: (value: AttachmentSnapshot) => void;
  preview.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const {result}=renderHook(()=>useAttachmentDraft("chat"));
  let pending!:Promise<void>;
  act(()=>{pending=result.current.addAppContext(appReference);});
  const rejected=expect(pending).rejects.toThrow("removed");
  act(()=>result.current.removeAttachment(result.current.attachments[0].key));
  await act(async()=>{finish(snapshot);await rejected;});
  expect(result.current.attachments).toEqual([]);
});

test("repeated oversized PDFs and PNGs never allocate a data URL or enter the draft", async () => {
  const read = vi.spyOn(FileReader.prototype, "readAsDataURL");
  try {
    const { result } = renderHook(() => useAttachmentDraft("chat"));
    const big = new Uint8Array(4 * 1024 * 1024 + 1);
    const files = [new File([big], "source.pdf"), new File([big], "source.png")];
    for (let i = 0; i < 40; i++) await act(() => result.current.addAttachments(files));
    expect(result.current.attachments).toEqual([]);
    expect(result.current.selectionError).toContain("4 MiB");
    expect(read).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
  } finally { read.mockRestore(); }
});

test("switching chats drops four MiB PDF and PNG input buffers", async () => {
  const draft = renderHook(({ id }) => useAttachmentDraft(id), { initialProps: { id: "first" } });
  preview.mockImplementation(async ({ name }) => ({ ...snapshot, id: name, name }));
  const block = new Uint8Array(4 * 1024 * 1024);
  const files = [new File([block], "source.pdf"), new File([block], "source.png")];
  for (let i = 0; i < 3; i++) {
    await act(() => draft.result.current.addAttachments(files));
    expect(draft.result.current.attachments).toHaveLength(2);
    for (const file of draft.result.current.attachments) expect(file.input?.data.length).toBe(5592408);
    draft.rerender({ id: String(i) });
    expect(draft.result.current.attachments).toHaveLength(0);
    preview.mockClear();
  }
});

test("a live selection reserves one slot and the latest edit wins across late previews", async () => {
  const { result } = renderHook(() => useAttachmentDraft("chat"));
  let finish!: (source: AttachmentSnapshot) => void;
  preview.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ ...snapshot, id: "new" });
  const select = (text: string) => result.current.stageReply(
    { name: "Notes", messageId: "m", text },
    async () => ({ ...appReference, result: { text } }), () => true, vi.fn(),
  );
  let pending!: Promise<unknown>;
  await act(async () => { pending = select("old"); });
  expect(result.current.invalid).toBe(true);
  await act(async () => { await select("new"); });
  await act(async () => { finish(snapshot); await expect(pending).rejects.toThrow("removed or replaced"); });
  expect(result.current.invalid).toBe(false);
  expect(result.current.attachments).toHaveLength(1);
  expect(result.current.attachments[0]?.snapshot?.id).toBe("new");
  expect(result.current.attachments[0]?.selection?.text).toBe("new");
});

test("removal revokes a pending selection and stale callbacks cannot modify another chat", async () => {
  const { result, rerender } = renderHook(({id}) => useAttachmentDraft(id), { initialProps: {id:"one"} });
  const stop = vi.fn();
  const stage = result.current.stageReply;
  const selection = {messageId:"m",name:"Notes",text:"My choice"};
  let resolve!: (reference: AppReference) => void;
  let pending!: Promise<unknown>;
  act(() => { pending = stage(selection, () => new Promise(done => {resolve=done;}), () => true, stop); });
  act(() => result.current.removeAttachment(result.current.attachments[0]!.key));
  await act(async () => { resolve(appReference); await expect(pending).rejects.toThrow("removed or replaced"); });
  expect(stop).toHaveBeenCalledOnce();
  expect(result.current.attachments).toEqual([]);
  rerender({id:"two"});
  await expect(stage(selection, async () => appReference, () => true, stop)).rejects.toThrow("Card closed");
  expect(preview).not.toHaveBeenCalled();
  expect(result.current.attachments).toEqual([]);
});

test("a dispatched app edit cannot leave a sendable stale attachment", async () => {
  const { result } = renderHook(() => useAttachmentDraft("chat"));
  preview.mockResolvedValue(snapshot);
  const stage = () => result.current.stageReply(
    { name: "Notes", messageId: "m", text: "Choice" },
    async () => appReference, () => true, vi.fn(),
  );
  let first!: Awaited<ReturnType<typeof stage>>;
  let next!: typeof first;
  await act(async () => { first = await stage(); });
  await act(async () => { next = await stage(); });
  expect(first.consume()).toBe(false);
  expect(result.current.invalid).toBe(false);
  act(() => { expect(next.consume()).toBe(true); });
  expect(next.consume()).toBe(false);
  expect(result.current.invalid).toBe(false);
  expect(result.current.attachments).toEqual([]);
  await act(async () => { await stage(); });
  expect(result.current.invalid).toBe(false);
});

test("a failed publication leaves other draft sources and normal Chat available", async () => {
  const { result } = renderHook(() => useAttachmentDraft("chat"));
  preview.mockResolvedValue(snapshot);
  await act(() => result.current.addAttachments([new File(["ok"], "source.txt")]));
  const original = result.current.attachments;
  await act(async () => {
    await expect(result.current.stageReply(
      { messageId: "m", name: "Notes", text: "Pending" },
      async () => { throw new Error("offline"); }, () => true, vi.fn(),
    )).rejects.toThrow("offline");
  });
  expect(result.current.attachments).toEqual(original);
  expect(result.current.invalid).toBe(false);
});
