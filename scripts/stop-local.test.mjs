import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { stopTestProcess } from "./test-process.mjs";

test("stop-local retains the service state until the process exits", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "cove-stop-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const scripts = path.join(root, "scripts");
  const script = path.join(scripts, "stop-local.sh");
  const state = path.join(root, ".artifacts", "cove-local-service.state");
  await mkdir(scripts);
  await mkdir(path.dirname(state));
  await copyFile(new URL("./stop-local.sh", import.meta.url), script);

  // Accept the shutdown request but leave the process alive. Skip real polling delays.
  for (const command of ["curl", "sleep"]) {
    await writeFile(path.join(scripts, command), "#!/bin/sh\nexit 0\n", { mode: 0o700 });
  }
  const service = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(async () => { await stopTestProcess(service); });
  await once(service, "spawn");
  const record = `pid=${service.pid}\nurl=http://127.0.0.1\ncontrol_token=${randomUUID()}\n`;
  await writeFile(state, record, { mode: 0o600 });
  const stop = () => spawnSync("sh", [script], {
    env: { ...process.env, PATH: scripts + path.delimiter + process.env.PATH },
    encoding: "utf8",
    timeout: 10000,
  });

  const pending = stop();
  assert.equal(pending.status, 1);
  assert.match(pending.stderr, /did not exit/);
  assert.doesNotMatch(pending.stdout, /stopped/);
  assert.ok((await readFile(state, "utf8")) === record);

  await stopTestProcess(service);
  const retry = stop();
  assert.equal(retry.status, 0, retry.stderr);
  await assert.rejects(readFile(state), { code: "ENOENT" });
});
