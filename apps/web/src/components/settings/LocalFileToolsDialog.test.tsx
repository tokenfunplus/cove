// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { chooseOption, setupControlTests } from "@/test/control-helpers";
import { processLocalFile } from "@/api/local-models";
import { LocalFileToolsDialog } from "./LocalFileToolsDialog";

vi.mock("@/api/hooks/useLocalModels", () => ({
  useLocalModels: () => ({ data: [
    { id: "whisper-small-int8", name: "Small", role: "transcription", state: "not_installed", runtime_ready: true },
    { id: "whisper-tiny", name: "Tiny", role: "transcription", state: "installed", runtime_ready: true },
    { id: "sensevoice", name: "SenseVoice", role: "transcription", state: "installed", runtime_ready: true },
    { id: "pp-ocrv6-small", name: "OCR Small", role: "ocr", state: "installed", runtime_ready: true },
  ] }),
}));
vi.mock("@/api/local-models", () => ({ processLocalFile: vi.fn() }));

setupControlTests();
afterEach(() => {
  cleanup();
  vi.mocked(processLocalFile).mockClear();
});

test("keeps edited OCR text until the draft accepts it", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  const onUseText = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.mocked(processLocalFile).mockResolvedValue({ text: "Recognized text" });
  const initialFile = new File(["image"], "Photo.png", { type: "image/png" });
  render(<LocalFileToolsDialog tool="ocr" initialFile={initialFile} onClose={onClose} onUseText={onUseText} />);

  await user.click(screen.getByRole("button", { name: "Extract text" }));
  const text = await screen.findByDisplayValue("Recognized text");
  await user.clear(text);
  await user.type(text, "Edited text");
  const add = screen.getByRole("button", { name: "Add to draft" });
  await user.click(add);
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue("Edited text")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("try adding the text again");
  await user.click(add);
  expect(onUseText.mock.calls).toEqual([["Edited text"], ["Edited text"]]);
  expect(onClose).toHaveBeenCalledOnce();
});

test("uses an installed model and keeps the recording when switching recognizers", async () => {
  const user = userEvent.setup();
  vi.mocked(processLocalFile).mockResolvedValue({ text: "First transcript" });
  render(<LocalFileToolsDialog tool="transcription" onClose={() => {}} />);
  const selector = screen.getByRole("combobox", { name: "Transcription model" });
  expect(selector.textContent).toBe("Tiny");
  const file = new File(["audio"], "memo.wav", { type: "audio/wav" });
  await user.upload(screen.getByLabelText("Choose an audio file"), file);
  await user.click(screen.getByRole("button", { name: "Transcribe audio" }));
  expect(await screen.findByDisplayValue("First transcript")).toBeTruthy();

  await chooseOption(user, selector, "SenseVoice");
  expect(screen.queryByDisplayValue("First transcript")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Transcribe audio" }));
  await screen.findByDisplayValue("First transcript");
  expect(vi.mocked(processLocalFile).mock.calls.map(call => call[0])).toEqual(["whisper-tiny", "sensevoice"]);
});

test("opens the model selected in Discover and uses it in Mini App review", async () => {
  const user = userEvent.setup();
  const run = vi.fn().mockResolvedValue({ text: "App transcript" });
  const share = vi.fn().mockResolvedValue(undefined);
  render(<LocalFileToolsDialog tool="transcription" initialModel="sensevoice" onClose={() => {}}
    app={{ name: "Recorder", run, share }} />);
  await user.upload(screen.getByLabelText("Choose an audio file"), new File(["audio"], "memo.wav", { type: "audio/wav" }));
  await user.click(screen.getByRole("button", { name: "Transcribe audio" }));
  await screen.findByDisplayValue("App transcript");
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ name: "memo.wav" }), expect.anything(), "", "sensevoice");
  expect(share).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Share with Recorder" }));
  expect(share).toHaveBeenCalledWith({ text: "App transcript" });
});
