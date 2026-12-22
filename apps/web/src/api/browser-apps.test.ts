import { expect, test, vi, beforeEach } from "vitest";
const calls = vi.hoisted(() => ({ request: vi.fn().mockResolvedValue({}) }));
vi.mock("./client", () => ({
  request: calls.request,
  fetchLocalService: vi.fn(),
}));
import { browserApps, type BrowserApp } from "./browser-apps";
import { fetchLocalService } from "./client";
beforeEach(() => calls.request.mockClear());
test("the forwarding transport rejects an App's operation/generation/approval override before HTTP", () => {
  const app = { id: "copy", generation: 1 } as BrowserApp;
  for (const params of [
    { method: "ai.generate", approved: true },
    { generation: 2 },
    { Method: "ai.generate" },
    { Approved: true },
  ])
    expect(() => browserApps.rpc(app, "sql.query", params)).toThrow(
      "Unexpected",
    );
  expect(calls.request).not.toHaveBeenCalled();
});
test("legitimate SQL is forwarded with the host identity and generation", async () => {
  const app = { id: "copy", generation: 7 } as BrowserApp;
  await browserApps.rpc(app, "sql.query", { statement: { sql: "SELECT 1" } });
  const [url, options] = calls.request.mock.calls[0];
  expect(url).toBe("/api/browser-apps/instances/copy/rpc");
  expect(JSON.parse(options.body)).toEqual({
    method: "sql.query",
    generation: 7,
    statement: { sql: "SELECT 1" },
  });
});

test("a boxed AI operation is rejected before transport", () => {
  expect(() =>
    browserApps.rpc(
      { id: "copy", generation: 1 } as BrowserApp,
      structuredClone(new String("ai.generate")) as never,
      { prompt: "blocked", approved: true },
    ),
  ).toThrow("Unsupported");
  expect(calls.request).not.toHaveBeenCalled();
});

test("the camera model is scoped to its approved local WAV request", async () => {
  const signal = new AbortController().signal;
  const app = {id:"booth", generation:3, revision:9} as BrowserApp;
  const fetch = vi.mocked(fetchLocalService);
  fetch.mockResolvedValueOnce(new Response("wave")).mockResolvedValueOnce(new Response("wave"));
  await browserApps.readSpeech(app, "Smile", 1, signal, "guide", undefined, "en", undefined, "kokoro-en");
  const [path, init] = fetch.mock.lastCall!;
  expect(path).toBe("/api/browser-apps/instances/booth/speech");
  expect(init!.signal).toBe(signal);
  expect(JSON.parse(String(init!.body))).toEqual({
    generation:3, revision:9, text:"Smile", rate:1, language:"en", role:"guide", cameraModelId:"kokoro-en",
  });
  await browserApps.readSpeech(app, "Hi", 1, signal);
  expect(JSON.parse(String(fetch.mock.lastCall![1]!.body))).toEqual({generation:3, revision:9, text:"Hi", rate:1});
});
