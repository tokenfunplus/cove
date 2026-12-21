import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("SDK imports require a trusted digest and version and fail closed on drift", async t => {
  const root = await mkdtemp(join(tmpdir(), "cove-sdk-sync-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const runtime = "services/local-service/internal/appruntime/assets";
  for (const dir of ["scripts", "bundle", "docs", runtime]) {
    await mkdir(join(root, dir), { recursive: true });
  }
  const script = "scripts/sync-mini-app-sdk.mjs";
  for (const [src, dest] of [
    [script, script],
    ["cove-sdk.lock.json", "bundle/manifest.json"],
    ["docs/cove-sdk.d.ts", "bundle/cove-sdk.d.ts"],
    [runtime + "/cove-sdk.js", "bundle/cove-sdk.js"],
  ]) {
    await copyFile(new URL("../" + src, import.meta.url), join(root, dest));
  }
  const run = (...args) => execFileSync(process.execPath, [script, ...args], {
    cwd: root, stdio: "pipe",
  });
  const manifest = await readFile(join(root, "bundle/manifest.json"));
  const digest = createHash("sha256").update(manifest).digest("hex");
  const { version } = JSON.parse(manifest);
  const sync = (v, hash) => run("--from", "bundle", "--version", v, "--sha256", hash);
  assert.throws(() => sync(version, "0".repeat(64)), /Manifest checksum mismatch/);
  assert.throws(() => sync("0.0.0-invalid", digest), /Unexpected SDK/);
  const wrongPackage = JSON.stringify({ ...JSON.parse(manifest), name: "@other/cove-sdk" });
  await writeFile(join(root, "bundle/manifest.json"), wrongPackage);
  assert.throws(() => sync(version, createHash("sha256").update(wrongPackage).digest("hex")), /Unexpected SDK/);
  await writeFile(join(root, "bundle/manifest.json"), manifest);
  sync(version, digest);
  run("--check");
  const target = join(root, runtime, "cove-sdk.js");
  await writeFile(target, "modified");
  assert.throws(() => run("--check"), /cove-sdk.js checksum mismatch/);
  await writeFile(join(root, "bundle/cove-sdk.d.ts"), "invalid");
  assert.throws(() => sync(version, digest), /cove-sdk.d.ts checksum mismatch/);
  assert.equal(await readFile(target, "utf8"), "modified");
});
