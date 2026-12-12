import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

test("Quick Look reads declared App metadata from stored and compressed archives", { skip: process.platform !== "darwin" }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "cove-quick-look-test-"));
  try {
    const manifest = {
      format: "cove.browser-app/1", name: "Notes", publisher: "test-publisher", version: "1.2.3",
      min_host_version: "0.1.0-beta.22", capabilities: ["files.open", "chat.attach"],
    };
    await writeFile(path.join(directory, "manifest.json"), JSON.stringify(manifest));
    await writeFile(path.join(directory, "index.html"), "<script>throw new Error('app code must stay unopened')</script>");
    const run = (command, args) => spawnSync(command, args, { cwd: directory, encoding: "utf8" });
    for (const mode of ["-0", "-9"]) {
      const zip = run("/usr/bin/zip", ["-q", mode, "fixture" + mode + ".coveapp", "manifest.json", "index.html"]);
      assert.equal(zip.status, 0, zip.stderr);
    }
    await writeFile(path.join(directory, "invalid.coveapp"), "not an archive");
    const main = path.join(directory, "main.swift");
    await writeFile(main, `import Foundation
do {
    let metadata = try PackagePreviewMetadata.load(URL(fileURLWithPath: CommandLine.arguments[1]))
    print(metadata.previewText)
} catch { exit(1) }
`);
    const binary = path.join(directory, "preview-metadata");
    const built = run("xcrun", ["swiftc", "-module-cache-path", path.join(directory, "module-cache"), "-o", binary,
      path.join(root, "apps/macos/QuickLook/PackagePreviewMetadata.swift"), main]);
    assert.equal(built.status, 0, built.stderr);
    for (const mode of ["-0", "-9"]) {
      const output = run(binary, ["fixture" + mode + ".coveapp"]);
      assert.equal(output.status, 0, output.stderr);
      assert.match(output.stdout, /^Notes\n/);
      assert.match(output.stdout, /Declared publisher: test-publisher/);
      assert.match(output.stdout, /Version: 1\.2\.3/);
      assert.match(output.stdout, /files\.open/);
      assert.doesNotMatch(output.stdout, /app code must stay unopened/);
    }
    assert.equal(run(binary, ["invalid.coveapp"]).status, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
