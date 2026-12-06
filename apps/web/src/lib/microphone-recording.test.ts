// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { recordMicrophone } from "./microphone-recording";

afterEach(() => vi.unstubAllGlobals());

test.each(["before", "during"])("cancelling %s the permission handoff stops the microphone stream", async timing => {
  let receive!: (stream: MediaStream) => void;
  const permission = new Promise<MediaStream>(resolve => { receive = resolve; });
  const getUserMedia = vi.fn(() => permission);
  const close = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", {mediaDevices: {getUserMedia}});
  vi.stubGlobal("AudioContext", class {
    resume = vi.fn().mockResolvedValue(undefined);
    close = close;
  });
  const controller = new AbortController();
  const recording = recordMicrophone(controller.signal);
  expect(getUserMedia).toHaveBeenCalledOnce();
  const stop = vi.fn();
  const media = {getTracks: () => [{stop}]} as unknown as MediaStream;
  if (timing === "during") {
    receive(media);
    await permission;
  }
  controller.abort();
  await expect(recording).rejects.toMatchObject({name: "AbortError"});
  expect(close).toHaveBeenCalledOnce();
  receive(media);
  await permission;
  expect(stop).toHaveBeenCalledOnce();
});
