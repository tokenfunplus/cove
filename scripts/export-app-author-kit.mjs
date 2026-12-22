import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../", import.meta.url));
const sources = {
  "browser-authoring.md": "docs/browser-app-authoring.md",
  "browser-app-manifest.schema.json": "docs/browser-app-manifest.schema.json",
  "examples/starter/manifest.json": "docs/browser-app-starter/manifest.json",
  "examples/starter/index.html": "docs/browser-app-starter/index.html",
};
const pageList = "services/local-service/internal/appruntime/testdata/page-list";
const optional = {
  "examples/page-list/manifest.json": `${pageList}/manifest.json`,
  "examples/page-list/index.html": `${pageList}/index.html`,
  "examples/page-list/list.js": `${pageList}/list.js`,
  "examples/page-list/cove-optional-inputs.json": `${pageList}/cove-optional-inputs.json`,
  "examples/local-studio/manifest.json": "docs/browser-app-examples/local-studio/manifest.json",
  "examples/local-studio/index.html": "docs/browser-app-examples/local-studio/index.html",
  "examples/local-images/manifest.json": "docs/browser-app-examples/local-images/manifest.json",
  "examples/local-images/index.html": "docs/browser-app-examples/local-images/index.html",
  "cove-sdk.d.ts": "docs/cove-sdk.d.ts",
  "images/browser-app-saved-proofs.png": "docs/images/browser-app-saved-proofs.png",
  "images/browser-app-saved-summary.png": "docs/images/browser-app-saved-summary.png",
  "images/browser-app-interactive-comparison.png": "docs/images/browser-app-interactive-comparison.png",
  "examples/starter/agent.md": "docs/browser-app-starter/agent.md",
  "examples/starter/inline.html": "docs/browser-app-starter/inline.html",
};
export const digest = bytes => createHash("sha256").update(bytes).digest("hex");

export async function exportAuthorKit({ root = project, output, ref } = {}) {
  if (!output) throw new Error("Provide an output directory");
  const git = (...args) => execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  let revision;
  try {
    revision = git("rev-parse", "--verify", ref ? `refs/tags/${ref}^{commit}` : "HEAD^{commit}");
  } catch (error) {
    if (ref) throw new Error("Stable kits must come from their exact release tag", { cause: error });
    throw error;
  }
  const source = async name => ref
    ? execFileSync("git", ["-C", root, "show", revision + ":" + name], {
        stdio: ["ignore", "pipe", "pipe"],
      })
    : readFile(resolve(root, name));
  const version = JSON.parse((await source("package.json")).toString()).version;
  if (ref && ref !== "v" + version)
    throw new Error("Stable kits must come from their exact release tag");

  await mkdir(output, { recursive: true });
  if ((await readdir(output)).length !== 0)
    throw new Error("Author kit output directory must be empty; choose a new output directory");

  const files = {};
  for (const [name, path] of Object.entries({ ...sources, ...optional })) {
    let bytes;
    try {
      bytes = await source(path);
    } catch (error) {
      if (name in optional) continue;
      throw error;
    }
    if (name.endsWith(".md")) {
      bytes = Buffer.from(bytes.toString()
        .replaceAll(`](../${pageList}/`, "](examples/page-list/")
        .replaceAll("](browser-app-examples/local-studio/)", "](examples/local-studio/)")
        .replaceAll("docs/browser-app-examples/local-images", "examples/local-images").replaceAll("](browser-app-examples/local-images/)", "](examples/local-images/)").replaceAll("](development.md)",
        `](https://github.com/tokenfunplus/cove/blob/${revision}/docs/development.md)`));
    }
    await mkdir(dirname(resolve(output, name)), { recursive: true });
    await writeFile(resolve(output, name), bytes);
    files[name] = digest(bytes);
  }
  const sdk = (await source("services/local-service/internal/appruntime/assets/cove-sdk.js")).toString();
  const contract = {
    format: "cove-app-author-kit/1",
    host_version: version,
    sdk_version: sdk.match(/sdkVersion: "([^"]+)"/)?.[1] ?? "legacy-1",
    channel: ref ? "stable" : "preview",
    source_revision: revision,
    source_dirty: ref ? false : git("status", "--porcelain", "--untracked-files=no") !== "",
    files,
  };
  contract.snapshot = digest(JSON.stringify(contract));
  await writeFile(resolve(output, "contract.json"), JSON.stringify(contract, null, 2) + "\n");
  return contract;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (!args[0] || args.length > 3 || args.length === 2 || (args[1] && args[1] !== "--ref"))
    throw new Error("Usage: export-app-author-kit.mjs OUTPUT [--ref vVERSION]");
  const kit = await exportAuthorKit({ output: resolve(args[0]), ref: args[2] });
  console.log(`Exported ${kit.channel} author kit for Cove ${kit.host_version} (${kit.snapshot.slice(0, 12)}).`);
}
