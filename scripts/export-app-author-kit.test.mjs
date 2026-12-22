import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { exportAuthorKit, digest } from "./export-app-author-kit.mjs";

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "cove-kit-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "repository");
  await mkdir(root);
  const git = (...args) => execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  const files = {
    "package.json": JSON.stringify({ version: "0.1.0-beta.15" }),
    "docs/browser-app-authoring.md": "# Released guide\n[Development](development.md)\n",
    "docs/browser-app-manifest.schema.json": "{}\n",
    "docs/browser-app-starter/manifest.json": "{}\n",
    "docs/browser-app-starter/index.html": "<!doctype html><title>Released starter</title>\n",
    "docs/images/browser-app-saved-proofs.png": Buffer.from([137, 80, 78, 71]),
    "services/local-service/internal/appruntime/assets/cove-sdk.js": '({sdkVersion: "1.0.0"});\n',
  };
  for (const [name, bytes] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), bytes);
  }
  // Keep the fixture independent of fetched tags and contributor Git configuration.
  git("init");
  git("add", ".");
  git("-c", "user.name=Test Author", "-c", "user.email=test@example.invalid",
    "-c", "commit.gpgsign=false", "commit", "-m", "Fixture release");
  git("-c", "tag.gpgsign=false", "tag", "v0.1.0-beta.15");
  return { dir, root, git };
}

test("stable author kit is reproducible from a release tag and ignores workspace changes", async t => {
  const { dir, root, git } = await fixture(t);
  const output = join(dir, "kit");
  const revision = git("rev-parse", "HEAD");
  await writeFile(join(root, "package.json"), JSON.stringify({ version: "0.1.0-beta.16" }));
  await writeFile(join(root, "docs/browser-app-authoring.md"), "# Unreleased guide\n");

  const kit = await exportAuthorKit({ root, output, ref: "v0.1.0-beta.15" });
  assert.equal(kit.host_version, "0.1.0-beta.15");
  assert.equal(kit.sdk_version, "1.0.0");
  assert.equal(kit.channel, "stable");
  assert.equal(kit.source_dirty, false);
  assert.equal(kit.source_revision, revision);
  assert.equal(kit.files["images/browser-app-saved-proofs.png"], digest(Buffer.from([137, 80, 78, 71])));
  for (const [file, hash] of Object.entries(kit.files)) {
    assert.equal(digest(await readFile(join(output, file))), hash);
  }
  assert.equal(await readFile(join(output, "browser-authoring.md"), "utf8"),
    `# Released guide\n[Development](https://github.com/tokenfunplus/cove/blob/${revision}/docs/development.md)\n`);
  assert.equal((await exportAuthorKit({ root, output: join(dir, "second-kit"), ref: "v0.1.0-beta.15" })).snapshot, kit.snapshot);
  await assert.rejects(exportAuthorKit({ root, output, ref: "HEAD" }), /exact release tag/);
});

test("stable author kits reject branch-only release names and peel annotated tags", async t => {
  const { dir, root, git } = await fixture(t);
  const ref = "v0.1.0-beta.15";
  const revision = git("rev-parse", "HEAD");
  git("tag", "-d", ref);
  git("branch", ref);
  await assert.rejects(exportAuthorKit({ root, output: join(dir, "branch-kit"), ref }), /exact release tag/);
  git("-c", "user.name=Test Author", "-c", "user.email=test@example.invalid",
    "-c", "tag.gpgsign=false", "tag", "-a", ref, "-m", "Fixture annotated release");
  // Make the identically named branch point at a different, incompatible commit.
  await writeFile(join(root, "package.json"), JSON.stringify({ version: "0.1.0-beta.16" }));
  git("add", ".");
  git("-c", "user.name=Test Author", "-c", "user.email=test@example.invalid",
    "-c", "commit.gpgsign=false", "commit", "-m", "Unreleased changes");
  git("branch", "-f", ref, "HEAD");
  const kit = await exportAuthorKit({ root, output: join(dir, "tag-kit"), ref });
  assert.equal(kit.source_revision, revision);
  assert.equal(kit.host_version, "0.1.0-beta.15");
  assert.equal(kit.channel, "stable");
  git("-c", "tag.gpgsign=false", "tag", "v0.1.0-beta.17");
  await assert.rejects(exportAuthorKit({ root, output: join(dir, "mismatched-kit"), ref: "v0.1.0-beta.17" }), /exact release tag/);
});

test("exports reject non-empty destinations without retaining preview-only files in stable kits", async t => {
  const { dir, root } = await fixture(t);
  const output = join(dir, "kit");
  await writeFile(join(root, "docs/cove-sdk.d.ts"), "// Preview SDK declarations\n");
  await exportAuthorKit({ root, output });
  const original = await readFile(join(output, "contract.json"));
  await assert.rejects(exportAuthorKit({ root, output, ref: "v0.1.0-beta.15" }), /output directory must be empty/);
  assert.deepEqual(await readFile(join(output, "contract.json")), original);
  assert.equal(await readFile(join(output, "cove-sdk.d.ts"), "utf8"), "// Preview SDK declarations\n");

  const stableOutput = join(dir, "stable");
  await mkdir(stableOutput);
  const kit = await exportAuthorKit({ root, output: stableOutput, ref: "v0.1.0-beta.15" });
  assert.equal("cove-sdk.d.ts" in kit.files, false);
  async function filesUnder(path, prefix = "") {
    const result = [];
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (entry.isDirectory()) result.push(...await filesUnder(join(path, entry.name), name + "/"));
      else result.push(name);
    }
    return result;
  }
  assert.deepEqual((await filesUnder(stableOutput)).sort(), [...Object.keys(kit.files), "contract.json"].sort());
});

test("the preview kit includes every local image in its author guide", async t => {
  const output = await mkdtemp(join(tmpdir(), "cove-preview-guide-"));
  t.after(() => rm(output, { recursive: true, force: true }));
  const kit = await exportAuthorKit({ output });
  const guide = await readFile(join(output, "browser-authoring.md"), "utf8");
  const images = [...guide.matchAll(/!\[[^\]]*\]\((images\/[^)]+)\)/g)];
  assert.ok(images.length > 0);
  for (const [, path] of images) {
    assert.ok(path in kit.files, `Missing guide image: ${path}`);
    assert.equal(digest(await readFile(join(output, path))), kit.files[path]);
  }
});

test("the exported browser table guide links to a complete Page List example", async t => {
  const output = await mkdtemp(join(tmpdir(), "cove-page-list-"));
  t.after(() => rm(output, { recursive: true, force: true }));
  const kit = await exportAuthorKit({ output });
  const guide = await readFile(join(output, "browser-authoring.md"), "utf8");
  assert.doesNotMatch(guide, /testdata\/page-list/);
  const example = join(output, "examples/page-list");
  const manifest = JSON.parse(await readFile(join(example, "manifest.json"), "utf8"));
  assert.equal(manifest.min_host_version, "0.1.0-beta.26");
  assert.equal(manifest.accepts, undefined);
  assert.deepEqual(JSON.parse(await readFile(join(example, "cove-optional-inputs.json"), "utf8")), ["cove.browser-table/1"]);
  for (const file of ["manifest.json", "index.html", "list.js", "cove-optional-inputs.json"]) {
    const path = "examples/page-list/" + file;
    assert.ok(guide.includes("](" + path + ")"), path);
    assert.equal(digest(await readFile(join(output, path))), kit.files[path]);
  }
});
