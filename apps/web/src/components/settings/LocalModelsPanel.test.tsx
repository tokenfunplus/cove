// @vitest-environment jsdom
import { setupControlTests, chooseOption } from "@/test/control-helpers";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { replaceBrowserSession } from "@/api/client";
import { localSuggestions } from "@/api/local-suggestions";
import * as localModels from "@/api/local-models";

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { LocalModelsPanel } from "./LocalModelsPanel";
import { localModelCatalog } from "@/lib/local-model-catalog";

setupControlTests();

afterEach(() => { cleanup(); replaceBrowserSession(""); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test("Cove Intent is visible before any search and shares one opt-in installation across views", async () => {
  replaceBrowserSession("fixture");
  const user = userEvent.setup();
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.spyOn(localModels, "getLocalModels").mockResolvedValue([]);
  const actions = vi.spyOn(localSuggestions, "intentModel").mockImplementation(async action => {
    const installed = action === "install" || action === "update";
    return { installed, revision: installed ? 1 : 0 };
  });
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><LocalModelsPanel manage /></QueryClientProvider>);
  const card = () => within(screen.getByRole("article", { name: "Cove Intent" }));
  expect(await card().findByRole("button", { name: "Install Cove Intent" })).toBeTruthy();
  expect(card().getByText(/Optional · ~156 KB/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Discover" }));
  expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  const first = within(screen.getAllByRole("article")[0]);
  expect(first.getByText("Cove Intent")).toBeTruthy();
  expect(actions.mock.calls).toEqual([["status"]]);
  await user.click(first.getByRole("button", { name: "Install Cove Intent" }));
  expect(await first.findByText("Installed · Revision 1")).toBeTruthy();
  expect(first.queryByRole("button", { name: "Uninstall" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Installed" }));
  expect(card().getByText("Installed · Revision 1")).toBeTruthy();
  expect(screen.queryByText("More local models")).toBeNull();
  await user.click(card().getByRole("button", { name: "Uninstall" }));
  expect(await card().findByRole("button", { name: "Install Cove Intent" })).toBeTruthy();
  expect(actions.mock.calls).toEqual([["status"], ["install"], ["remove"]]);
  expect(fetch).not.toHaveBeenCalled();
});

test("larger integrated chat models appear by default and respect file-size filters", async () => {
  const user = userEvent.setup();
  render(<LocalModelsPanel />);
  const larger = [
    "Qwen3.5 2B", "LFM2 2.6B", "Ministral 3 3B Instruct",
    "Qwen3.5 4B", "Gemma 3 4B IT", "Phi-4 Mini Instruct", "SmolLM3 3B",
  ];
  for (const name of ["Qwen2.5 1.5B Instruct", "Qwen2.5 Coder 1.5B Instruct", "Gemma 3 1B IT", ...larger]) {
    expect(screen.getByText(name)).toBeTruthy();
  }
  await user.click(screen.getByRole("button", { name: "Filters" }));
  await chooseOption(user, screen.getByRole("combobox", { name: "Model file size" }), "Up to 1.5 GB");
  for (const name of larger) expect(screen.queryByText(name)).toBeNull();
  expect(screen.getByText("Qwen2.5 1.5B Instruct")).toBeTruthy();
  await chooseOption(user, screen.getByRole("combobox", { name: "Model file size" }), "Up to 1 GB");
  expect(screen.getByText("Gemma 3 1B IT")).toBeTruthy();
  expect(screen.queryByText("Qwen2.5 1.5B Instruct")).toBeNull();
  expect(screen.queryByText("Qwen2.5 Coder 1.5B Instruct")).toBeNull();
  await chooseOption(user, screen.getByRole("combobox", { name: "Model file size" }), "Up to 500 MB");
  expect(screen.queryByText("Gemma 3 1B IT")).toBeNull();
  await user.click(screen.getAllByRole("button", { name: "Reset filters" })[0]);
  expect(screen.getByText("Qwen2.5 Coder 1.5B Instruct")).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Model file size" }).textContent).toBe("Up to 2.5 GB");
});

test("task, language, size, and search filters combine and can be reset", async () => {
  const user = userEvent.setup();
  render(<LocalModelsPanel />);
  await user.click(screen.getByRole("button", { name: "Filters" }));
  expect(screen.getAllByRole("article")).toHaveLength(localModelCatalog.filter(model=>model.availability==="ready").length+6);
  await chooseOption(user, screen.getByRole("combobox", { name: "Task" }), "Find documents");
  await chooseOption(user, screen.getByRole("combobox", { name: "Language" }), "Chinese");
  await chooseOption(user, screen.getByRole("combobox", { name: "Model file size" }), "Up to 50 MB");
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.getByRole("article", { name: "Find Chinese documents by meaning" })).toBeTruthy();
  await user.type(screen.getByRole("searchbox"), "whisper");
  expect(screen.queryAllByRole("article")).toHaveLength(0);
  expect(screen.getByRole("heading", { name: "No models match these filters." })).toBeTruthy();
  await user.click(screen.getAllByRole("button", { name: "Reset filters" })[0]);
  expect(screen.getAllByRole("article")).toHaveLength(localModelCatalog.filter(model=>model.availability==="ready").length+6);
  expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  await user.type(screen.getByRole("searchbox"), "QWEN gguf");
  expect(screen.getAllByRole("article")).toHaveLength(10);
  await user.click(screen.getByRole("button", { name: "Available in Cove" }));
  expect(screen.getAllByRole("article")).toHaveLength(8);
  expect(screen.getByText("Qwen2.5 0.5B Instruct")).toBeTruthy();
  await user.clear(screen.getByRole("searchbox"));
  await user.click(screen.getByRole("button", { name: "All models" }));
  await user.type(screen.getByRole("searchbox"), "rerank");
  expect(screen.getAllByRole("article")).toHaveLength(3);
  expect(screen.getByText("MS MARCO MiniLM L6 v2")).toBeTruthy();
});

test("discovery stays offline and distinguishes source files from installed capabilities", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const user = userEvent.setup();
  render(<LocalModelsPanel />);
  await user.click(screen.getByRole("button", { name: "Filters" }));
  expect(screen.getByText(/Explore-only entries link to source files/)).toBeTruthy();
  const chinese = screen.getByRole("article", { name: "Find Chinese documents by meaning" });
  await user.click(within(chinese).getByText("Files and requirements"));
  expect(within(chinese).getByText("Community conversion")).toBeTruthy();
  expect(within(chinese).getByText("bge-small-zh-v1.5-q8_0.gguf")).toBeTruthy();
  const files = within(chinese).getByRole("link", { name: /View files/ });
  expect(files.getAttribute("href")).toContain("CompendiumLabs/bge-small-zh-v1.5-gguf/tree/5bf683e6");
  expect(files.getAttribute("target")).toBe("_blank");
  expect(files.getAttribute("rel")).toContain("noreferrer");
  await chooseOption(user, screen.getByRole("combobox", { name: "Task" }), "Write offline");
  expect(screen.getAllByRole("article")).toHaveLength(14);
  expect(fetch).not.toHaveBeenCalled();
});

test("new task families combine with language, size, and integration filters", async () => {
  const user = userEvent.setup();
  render(<LocalModelsPanel />);
  await user.click(screen.getByRole("button", { name: "Filters" }));
  await chooseOption(user, screen.getByRole("combobox", { name: "Task" }), "Translate");
  expect(screen.getAllByRole("article")).toHaveLength(2);
  expect(screen.getByText("OPUS-MT EN-ZH")).toBeTruthy();
  expect(screen.getByText("OPUS-MT ZH-EN")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Available in Cove" }));
  expect(screen.queryAllByRole("article")).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "Available in Cove" }));
  await chooseOption(user, screen.getByRole("combobox", { name: "Task" }), "Speak text");
  await chooseOption(user, screen.getByRole("combobox", { name: "Language" }), "Chinese");
  expect(screen.getByText("Kokoro 82M v1.1 \u00b7 Chinese",{exact:true})).toBeTruthy();
  await chooseOption(user, screen.getByRole("combobox", { name: "Model file size" }), "Up to 100 MB");
  expect(screen.queryAllByRole("article")).toHaveLength(0);
  await chooseOption(user, screen.getByRole("combobox", { name: "Model file size" }), "Up to 250 MB");
  const chineseSpeech = screen.getByRole("article", {name:"Read Chinese text aloud"});
  expect(screen.getAllByRole("article")).toHaveLength(2);
  await user.click(within(chineseSpeech).getByText("Files and requirements"));
  expect(within(chineseSpeech).getByText("voices.bin")).toBeTruthy();
  expect(within(chineseSpeech).getByText("model.int8.onnx")).toBeTruthy();
});

test("tiny image tools and text-language detection remain discoverable without network calls", async () => {
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  const user = userEvent.setup(); render(<LocalModelsPanel />);
  await user.click(screen.getByRole("button", { name: "Filters" }));
  await chooseOption(user, screen.getByRole("combobox", { name: "Model file size" }), "Up to 10 MB");
  await chooseOption(user, screen.getByRole("combobox", { name: "Task" }), "Work with images");
  expect(screen.getByText("MobileNetV4 Conv Small")).toBeTruthy();
  expect(screen.getByText("MODNet")).toBeTruthy();
  expect(screen.queryByText("DETR ResNet 50")).toBeNull();
  await chooseOption(user, screen.getByRole("combobox", { name: "Task" }), "Classify text");
  expect(screen.getByText("fastText Language ID 176")).toBeTruthy();
  expect(screen.getByText("~917 KB")).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
});

test("discovery separates integrated models and reveals more candidates without losing the result count", async () => {
  const user = userEvent.setup();
  render(<LocalModelsPanel />);
  expect(screen.getByRole("button", { name: "Filters" }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("combobox", { name: "Language" })).toBeNull();
  const ready = screen.getByRole("region", { name: /Ready to use in Cove/ });
  const explore = screen.getByRole("region", { name: /Explore other models/ });
  expect(within(ready).getAllByRole("article")).toHaveLength(localModelCatalog.filter(model=>model.availability==="ready").length);
  expect(within(explore).getAllByRole("article")).toHaveLength(6);
  expect(within(explore).queryByRole("button", { name: /Download/ })).toBeNull();
  await user.click(within(explore).getByRole("button", { name: "Show 6 more models" }));
  expect(within(explore).getAllByRole("article")).toHaveLength(12);
  expect(screen.getByRole("status").textContent).toBe(`${localModelCatalog.length} of ${localModelCatalog.length} models`);
  await user.click(screen.getByRole("button", { name: "Filters" }));
  await chooseOption(user, screen.getByRole("combobox", { name: "Sort models" }), "Smallest files first");
  expect(within(explore).getAllByRole("article")).toHaveLength(6);
  expect(within(explore).getAllByRole("article")[0].getAttribute("aria-labelledby")).toBe("local-model-fasttext-language");
  await chooseOption(user, screen.getByRole("combobox", { name: "Task" }), "Transcribe speech");
  expect(within(ready).getByText("Whisper Small INT8")).toBeTruthy();
  await chooseOption(user, screen.getByRole("combobox", { name: "Task" }), "Improve search");
  expect(within(ready).getByText("Qwen3 Reranker 0.6B Q8_0")).toBeTruthy();
  await chooseOption(user, screen.getByRole("combobox", { name: "Task" }), "Classify text");
  expect(within(ready).getByText("Cove Intent")).toBeTruthy();
  await chooseOption(user, screen.getByRole("combobox", { name: "Task" }), "Translate");
  expect(screen.queryByRole("region", { name: /Ready to use in Cove/ })).toBeNull();
  expect(screen.getByText("No integrated model matches these filters yet.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "See available models" }));
  expect(screen.getAllByRole("article")).toHaveLength(localModelCatalog.filter(model=>model.availability==="ready").length);
  expect(screen.queryByRole("region", { name: /Explore other models/ })).toBeNull();
});


test("Discover keeps all three sprite generators in the smaller image download tier", async () => {
  const user = userEvent.setup();
  render(<LocalModelsPanel />);
  await chooseOption(user, screen.getByRole("combobox", {name:"Task"}), "Generate images");
  expect(screen.getByText("SD-Turbo")).toBeTruthy();
  expect(screen.getByText("LCM DreamShaper v7")).toBeTruthy();
  await user.click(screen.getByRole("button", {name:"Filters"}));
  await chooseOption(user, screen.getByRole("combobox", {name:"Model file size"}), "Up to 1.5 GB");
  expect(screen.queryAllByRole("article")).toHaveLength(3);
  for (const name of ["mini-pixel-art M-P1", "UbaNova-32", "Pixel32 Bilingual v3 Reflow"]) {
    expect(screen.getByText(name)).toBeTruthy();
  }
  expect(screen.queryByText("SD-Turbo")).toBeNull();
  expect(screen.queryByText("LCM DreamShaper v7")).toBeNull();
  await chooseOption(user, screen.getByRole("combobox", {name:"Task"}), "Work with images");
  expect(screen.getByText("InternVL3 1B")).toBeTruthy();
  expect(screen.getByText("SmolVLM2 500M")).toBeTruthy();
});
