// Opt-in acceptance with installed local weights, isolated from personal data.
import assert from "node:assert/strict";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { instructions, changedNumbers } from "../src/components/tasks/instructions.ts";
import { prepareFields, invalidField } from "../src/components/tasks/fields.ts";

export async function copyTaskModels(models, temp) {
  for (const name of ["pp-ocrv6-small", "qwen-small-chat"]) {
    await cp(join(models, name), join(temp, "models", name), { recursive: true });
  }
}

const cases = [
  [
    "taxi",
    ["City Taxi", "2026-12-19", "Fare CNY 40.00", "Discount CNY 1.50", "Total CNY 38.50"],
    "receipt",
    { merchant: "City Taxi", date: "2026-12-19", amount: "38.50", currency: "CNY" },
  ],
  [
    "ride",
    ["\u57ce\u5e02\u51fa\u79df\u8f66", "2026-12-19", "\u6253\u8f66\u8d39", "\u5b9e\u4ed8  38.50 \u5143"],
    "receipt",
    { merchant: "\u57ce\u5e02\u51fa\u79df\u8f66", date: "2026-12-19", amount: "38.50", currency: "CNY" },
  ],
  [
    "meeting",
    [
      "\u9879\u76ee\u4f1a\u8bae",
      "\u660e\u5929\u4e0b\u5348\u4e09\u70b9\u534a\u5f00\u4f1a",
      "\u65f6\u957f45\u5206\u949f",
    ],
    "calendar",
    { title: "\u9879\u76ee\u4f1a\u8bae", date: "2026-12-20", time: "15:30", minutes: "45" },
  ],
  [
    "study",
    [
      "\u65e5\u672c\u8a9e\u306e\u5fa9\u7fd2",
      "\u99c5\u306f\u3069\u3053\u3067\u3059\u304b",
      "Where is the station?",
    ],
    "japanese",
    { question: "\u99c5\u306f\u3069\u3053\u3067\u3059\u304b", answer: "Where is the station?" },
  ],
  [
    "price",
    ["Store A  $18.50", "Store B  $24.00"],
    "calculate",
    { description: "Store A $18.50\nStore B $24.00" },
  ],
];

function renderFixture(rows) {
  const card = document.createElement("article");
  card.id = "task-model-fixture";
  card.style.cssText =
    "position:fixed;top:0;left:0;width:710px;height:466px;padding:40px 72px;background:white;color:#252939;font:30px/1.98 Arial,sans-serif;z-index:2147483647";
  for (const row of rows) {
    const line = document.createElement("div");
    line.textContent = row;
    card.appendChild(line);
  }
  document.body.appendChild(card);
  return document.fonts.ready.then(() => true);
}

export async function runTaskModels({ api, cdp, evaluate, evidenceDir }) {
  const output = join(evidenceDir, "native");
  await mkdir(output, { recursive: true });
  const results = [];
  for (const [name, rows, step, expected] of cases) {
    await evaluate("(" + renderFixture.toString() + ")(" + JSON.stringify(rows) + ")");
    let capture;
    try {
      capture = await cdp("Page.captureScreenshot", {
        format: "png",
        clip: { x: 0, y: 0, width: 710, height: 466, scale: 1 },
      });
    } finally {
      await evaluate("document.getElementById('task-model-fixture')?.remove()");
    }
    await writeFile(join(output, name + ".png"), Buffer.from(capture.data, "base64"));
    const start = performance.now();
    const { text } = await api("/api/local-models/pp-ocrv6-small/process", "POST", {
      name: name + ".png",
      data: capture.data,
    });
    const elapsed = Math.round(performance.now() - start);
    const fields = prepareFields(step, text, new Date(2026, 11, 19));
    assert.equal(invalidField(step, fields), "", name);
    for (const [key, value] of Object.entries(expected)) {
      assert.equal(fields[key].replace(/ +/g, " "), value, name + " " + key);
    }
    results.push({ name, text, elapsed, fields });
    console.log(name + " OCR and fields passed in " + elapsed + " ms");
  }
  await writeFile(join(output, "ocr.json"), JSON.stringify(results, null, 2));
  const transforms = [];
  for (const [instruction, source, pattern] of [
    [instructions.translate, "The taxi fare was 38.50 yuan.", /38\.50/],
    [instructions.translate, "The meeting starts at 15:30 tomorrow.", /15:30/],
    [
      "List only the next action, including the time.",
      "Please review the project proposal at 15:30 tomorrow.",
      /15:30/,
    ],
    [
      "Extract the amount. Return only the amount.",
      "\u672c\u6b21\u6253\u8f66\u5b9e\u4ed838.50\u5143\u3002",
      /38\.50/,
    ],
  ]) {
    const start = performance.now();
    const { output: result } = await api("/api/local-suggestions/transform", "POST", {
      model_id: "qwen-small-chat",
      instruction,
      source,
    });
    const elapsed = Math.round(performance.now() - start);
    transforms.push({ instruction, source, result, elapsed });
    await writeFile(join(output, "transforms.json"), JSON.stringify(transforms, null, 2));
    assert.match(result, pattern);
    if (instruction === instructions.translate) {
      assert.match(result, /\p{Script=Han}/u);
      assert.equal(changedNumbers(source, result), false);
      assert.doesNotMatch(result, /(?:\u4e0a\u5348|\u65e9\u4e0a|\u51cc\u6668)\s*15:30/);
    }
    console.log("Local transform preserved the requested value in " + elapsed + " ms");
  }
  return output;
}
