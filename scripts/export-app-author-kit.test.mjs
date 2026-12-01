import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { exportAuthorKit, digest } from "./export-app-author-kit.mjs";

test("stable author kit is reproducible from a release tag and ignores workspace changes", async t => {
  const dir = await mkdtemp(join(tmpdir(), "cove-kit-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "repository");
  const output = join(dir, "kit");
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
  const revision = git("rev-parse", "HEAD");
  await writeFile(join(root, "package.json"), JSON.stringify({ version: "0.1.0-beta.16" }));
  await writeFile(join(root, "docs/browser-app-authoring.md"), "# Unreleased guide\n");

  const kit = await exportAuthorKit({ root, output, ref: "v0.1.0-beta.15" });
  assert.equal(kit.host_version, "0.1.0-beta.15");
  assert.equal(kit.sdk_version, "1.0.0");
  assert.equal(kit.channel, "stable");
  assert.equal(kit.source_dirty, false);
  assert.equal(kit.source_revision, revision);
  for (const [file, hash] of Object.entries(kit.files)) {
    assert.equal(digest(await readFile(join(output, file))), hash);
  }
  assert.equal(await readFile(join(output, "browser-authoring.md"), "utf8"),
    `# Released guide\n[Development](https://github.com/tokenfunplus/cove/blob/${revision}/docs/development.md)\n`);
  assert.equal((await exportAuthorKit({ root, output, ref: "v0.1.0-beta.15" })).snapshot, kit.snapshot);
  await assert.rejects(exportAuthorKit({ root, output, ref: "HEAD" }), /exact release tag/);
});
