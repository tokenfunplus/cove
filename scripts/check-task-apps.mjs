import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Match the exact stable archives exercised in the packaged task acceptance run.
export const requirements = [
  [
    "cove",
    "calca",
    "0.7.0",
    "sheets.prepare",
    "995f9997ff37cd163919fe94158e88d81961331288bb0a68df8584246025f09d",
  ],
  [
    "cove",
    "dayflow",
    "0.1.8",
    "schedule.prepare",
    "20d2c6a9d36f1cd96b2b0ecb7d6a63fd1b9b6f6631ea02549321ca9297724296",
  ],
  [
    "cove",
    "japanese-review-book",
    "3.1.0",
    "review.addQuestion",
    "18f70de79df814f32f6a4f61436c6d3efa156bf11927d1f45452e3d7ab67f6f0",
  ],
  [
    "bookshelf",
    "reading-inbox",
    "3.1.0",
    "inbox.add",
    "a411503e6464604ad4bd94820419ebaa3d58ccc9e16bf40f14cad4d2ba105506",
  ],
  [
    "cove",
    "receipt-ledger",
    "0.3.0",
    "receipt.add",
    "5c96fae0891f5a599b01010fb495dd8a9d822a81d342d9e05b31e098935b1ba6",
  ],
];

export function verifyTaskApps(catalog) {
  const missing = [];
  for (const [publisher, app, version, action, digest] of requirements) {
    const found = catalog.releases.some(
      ({ manifest, channel, digest: hash }) =>
        channel === "stable" &&
        digest === hash &&
        manifest.publisher === publisher &&
        manifest.app === app &&
        manifest.version === version &&
        manifest.actions?.some((a) => a.name === action),
    );
    if (!found) missing.push(publisher + "/" + app + " " + version + " (" + action + ")");
  }
  if (missing.length) throw new Error("Missing or changed task releases: " + missing.join(", "));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  verifyTaskApps(JSON.parse(readFileSync(process.argv[2], "utf8")));
  console.log("All five reviewed task packages match the stable catalog.");
}
