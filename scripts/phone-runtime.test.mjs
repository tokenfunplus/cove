import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { syncPhoneRuntime } from "../services/local-service/internal/phoneweb/sync.mjs";

const source = new URL("../services/local-service/internal/phoneweb/", import.meta.url);

function fixture(t) {
  const work = mkdtempSync(join(tmpdir(), "cove-runtime-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const bundle = join(work, "bundle"), target = join(work, "embedded");
  cpSync(new URL("assets/", source), join(bundle, "public/phone"), { recursive: true });
  cpSync(new URL("phone-runtime.json", source), join(bundle, "phone-runtime.json"));
  return { bundle, target };
}

test("an offline import reproduces all embedded assets and both generated policies", t => {
  const { bundle, target } = fixture(t);
  const version = syncPhoneRuntime({ check: true });
  assert.equal(syncPhoneRuntime({ bundle, target }), version);
  assert.equal(syncPhoneRuntime({ bundle, target, check: true }), version);
  assert.equal(syncPhoneRuntime({ target, check: true }), version);
  assert.deepEqual(readFileSync(join(target, "policy_generated.go")), readFileSync(new URL("policy_generated.go", source)));
  appendFileSync(join(target, "policy_generated.go"), "\n");
  assert.throws(() => syncPhoneRuntime({ target, check: true }), /policies differ/);
  syncPhoneRuntime({ bundle, target });
  appendFileSync(join(target, "assets/apps.js"), "\n");
  assert.throws(() => syncPhoneRuntime({ target, check: true }), /differ/);
});

test("an invalid bundle never updates the embedded runtime", t => {
  const { bundle, target } = fixture(t);
  const version = syncPhoneRuntime({ bundle, target });
  const pin = join(bundle, "phone-runtime.json");
  const original = readFileSync(pin, "utf8");
  const manifest = JSON.parse(original);
  for (const changes of [
    { phonePolicy: "default-src *" }, { appPolicy: "sandbox" },
    { version: "0".repeat(64) }, { files: {} }, { format: "cove.phone-runtime/2" },
  ]) {
    writeFileSync(pin, JSON.stringify({ ...manifest, ...changes }, null, 2) + "\n");
    assert.throws(() => syncPhoneRuntime({ bundle, target }), /runtime/);
  }
  writeFileSync(pin, original);
  const asset = join(bundle, "public/phone/tasks.js");
  appendFileSync(asset, "\n");
  assert.throws(() => syncPhoneRuntime({ bundle, target }), /differ/);
  rmSync(asset);
  assert.throws(() => syncPhoneRuntime({ bundle, target }), /seven/);
  symlinkSync(join(target, "assets/tasks.js"), asset);
  assert.throws(() => syncPhoneRuntime({ bundle, target }), /seven/);
  assert.equal(syncPhoneRuntime({ target, check: true }), version);
});

test("import rejects linked manifests and never follows a linked output", t => {
  const { bundle, target } = fixture(t);
  const version = syncPhoneRuntime({ bundle, target });
  const manifest = join(bundle, "phone-runtime.json");
  rmSync(manifest);
  symlinkSync(join(target, "phone-runtime.json"), manifest);
  assert.throws(() => syncPhoneRuntime({ bundle, target }), { code: "ELOOP" });
  assert.equal(syncPhoneRuntime({ target, check: true }), version);

  rmSync(manifest);
  cpSync(join(target, "phone-runtime.json"), manifest);
  const policy = join(target, "policy_generated.go");
  rmSync(policy);
  symlinkSync(manifest, policy);
  const original = readFileSync(manifest);
  assert.throws(() => syncPhoneRuntime({ bundle, target }), /regular phone runtime/);
  assert.deepEqual(readFileSync(manifest), original);
});
