import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { downloadVerifiedRuntime } from "./download-verified-runtime.mjs";

const bytes = Buffer.from("Pinned runtime archive");
const digest = createHash("sha256").update(bytes).digest("hex");
const url = "https://github.com/example/runtime/releases/download/v1/runtime.zip?existing=1";

test("a failed release download retries the original URL with a fresh cache key", async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "cove-runtime-download-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const target = path.join(directory, "runtime.zip");
  const addresses = [];
  await downloadVerifiedRuntime(target, url, digest, (command, args) => {
    assert.equal(command, "curl");
    assert.equal(args[args.indexOf("--proto") + 1], "=https");
    assert.equal(args[args.indexOf("--proto-redir") + 1], "=https");
    const partial = args[args.indexOf("--output") + 1];
    addresses.push(new URL(args.at(-1)));
    if (addresses.length === 1) {
      writeFileSync(partial, "Expired redirect error body");
      return { status: 56 };
    }
    writeFileSync(partial, bytes);
    return { status: 0 };
  });
  assert.equal(addresses.length, 2);
  assert.equal(addresses[0].href, url);
  assert.equal(addresses[1].origin, addresses[0].origin);
  assert.equal(addresses[1].pathname, addresses[0].pathname);
  assert.equal(addresses[1].searchParams.get("existing"), "1");
  assert(addresses[1].searchParams.get("cove_retry"));
  assert.deepEqual(await readFile(target), bytes);
  await assert.rejects(readFile(target + ".partial"), { code: "ENOENT" });
});

test("persistent download failures stop after three attempts and clean partial files", async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "cove-runtime-download-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const target = path.join(directory, "runtime.zip");
  const addresses = [];
  await assert.rejects(downloadVerifiedRuntime(target, url, digest, (_, args) => {
    addresses.push(args.at(-1));
    writeFileSync(target + ".partial", "Failed response");
    return { status: 22 };
  }), /runtime.zip after 3 attempts/);
  assert.equal(new Set(addresses).size, 3);
  await assert.rejects(readFile(target), { code: "ENOENT" });
  await assert.rejects(readFile(target + ".partial"), { code: "ENOENT" });
});

test("checksum failure preserves the previous artifact and does not retry untrusted bytes", async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "cove-runtime-download-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const target = path.join(directory, "runtime.zip");
  await writeFile(target, "Previous artifact");
  let attempts = 0;
  await assert.rejects(downloadVerifiedRuntime(target, url, digest, () => {
    attempts++;
    writeFileSync(target + ".partial", "Wrong archive");
    return { status: 0 };
  }), /SHA-256 mismatch: runtime.zip/);
  assert.equal(attempts, 1);
  assert.equal(await readFile(target, "utf8"), "Previous artifact");
  await assert.rejects(readFile(target + ".partial"), { code: "ENOENT" });
});
