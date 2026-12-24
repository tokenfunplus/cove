import speechRegistry from "../../../../services/local-service/internal/speech/models.json";
import { expect, test } from "vitest";
import { filterLocalModels, localModelCatalog, localModelCatalogMaxWeightMB, localModelPurposes } from "./local-model-catalog";

test("the catalog covers each advertised task and reserves Cove installation for integrated models", () => {
  expect(new Set(localModelCatalog.map(model => model.id)).size).toBe(localModelCatalog.length);
  for (const purpose of localModelPurposes) {
    expect(filterLocalModels({query:"",purpose,language:"all",maxWeightMB:localModelCatalogMaxWeightMB}).length).toBeGreaterThan(0);
  }
  expect(localModelCatalog.filter(model => model.availability === "ready").map(model => model.id).sort()).toEqual(["cove-intent", "pp-lcnet-doc-ori", "slanet-plus", "gtcrn", "silero-vad", "sam21-tiny", "pp-doclayout-v3", "uvdoc", "depth-anything-v2-small", "siglip2-base", "qwen3-reranker-06b", "bge-small-zh", "birefnet-lite", "gemma3-1b-chat", "qwen35-2b-chat", "lfm2-2-6b-chat", "ministral3-3b-chat", "qwen35-4b-chat", "gemma3-4b-chat", "phi4-mini-chat", "smollm3-3b-chat", "internvl3-1b", "kitten-nano-en", "kokoro-en", "kokoro-zh", "lcm-dreamshaper-v7", "melo-zh-en", "mini-pixel-art-m-p1", "pixel32-bilingual", "pocket-tts-en", "pp-ocrv6-small", "qwen-small-chat", "qwen25-1-5b-chat", "qwen25-coder-1-5b-chat", "qwen3-abliterated-chat", "qwen3-embedding-06b", "sd-turbo", "sensevoice", "smolvlm2-500m", "supertonic-3-ja", "ubanova-32", "whisper-base", "whisper-medium-q5-0", "whisper-small-int8", "whisper-tiny"].sort());
  expect(filterLocalModels({query:"",purpose:"all",language:"all",maxWeightMB:localModelCatalogMaxWeightMB})).toHaveLength(localModelCatalog.length);
});

test("two-gigabyte text models label their language coverage and quantization", () => {
  const filters = { query: "gguf", purpose: "write", maxWeightMB: 2500, availability: "ready" } as const;
  const english = filterLocalModels({ ...filters, language: "en" });
  const chinese = filterLocalModels({ ...filters, language: "zh" });
  const japanese = filterLocalModels({ ...filters, language: "ja" });
  for (const [id, quant] of [
    ["qwen35-4b-chat", "Q3_K_M"],
    ["gemma3-4b-chat", "Q3_K_M"],
    ["phi4-mini-chat", "Q3_K_M"],
    ["smollm3-3b-chat", "Q4_K_M"],
  ]) {
    const model = english.find(item => item.id === id)!;
    expect(model.role).toBe("Chat model");
    expect(model.files).toHaveLength(1);
    expect(model.files[0].endsWith(`-${quant}.gguf`)).toBe(true);
    expect(model.format).toContain(quant);
    expect(chinese.includes(model)).toBe(id !== "smollm3-3b-chat");
    expect(japanese.includes(model)).toBe(id !== "smollm3-3b-chat");
  }
});

test("Cove Intent points to the reviewed model in the publisher's organization", () => {
  const model = localModelCatalog.find(entry => entry.id === "cove-intent")!;
  expect(model.modelUrl).toBe("https://huggingface.co/TokenFunPlus/cove-intent");
  expect(model.filesUrl).toBe(`${model.modelUrl}/tree/${model.revision}`);
});

test("source entries expose bounded file selections, HTTPS provenance, and pinned revisions where supplied", () => {
  for (const model of localModelCatalog) {
    expect(model.files.length).toBeGreaterThan(0);
    expect(model.weightMB).toBeGreaterThan(0);
    expect(model.weightMB).toBeLessThanOrEqual(localModelCatalogMaxWeightMB);
    expect(model.license).not.toBe("");
    for (const url of [model.filesUrl, model.modelUrl, model.licenseUrl]) expect(new URL(url).protocol).toBe("https:");
    if (model.revision) {
      expect(model.revision).toMatch(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/);
      if(model.revision.length===40)expect(model.filesUrl).toContain(model.revision);
    }
  }
});


test("every speech download matches the native installation manifest",()=>{
 const speech=localModelCatalog.filter(model=>model.purpose==="speak");
 expect(speech.map(model=>model.id).sort()).toEqual(speechRegistry.map(model=>model.id).sort());
 for(const model of speech){const native=speechRegistry.find(item=>item.id===model.id)!;expect(model.availability).toBe("ready");expect(model.weightMB).toBe(Math.round(native.bytes/100000)/10);expect(model.files).toEqual(native.required);}
});
