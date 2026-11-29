import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { stopTestProcess } from "./test-process.mjs";

test("cleanup accepts children whose exit event already occurred", async () => {
  const child = spawn(process.execPath, ["-e", "process.exit(0)"]);
  await once(child, "exit");
  assert.equal(await stopTestProcess(child, 50), false);
});
test("cleanup confirms SIGKILL before returning for a child ignoring SIGTERM", async () => {
  const child = spawn(process.execPath, ["-e", "process.on('SIGTERM',()=>{});console.log('ready');setInterval(()=>{},1000)"], {stdio:["ignore","pipe","ignore"]});
  try {
    await once(child.stdout, "data");
    assert.equal(await stopTestProcess(child, 50), true);
    assert.equal(child.signalCode, "SIGKILL");
  } finally { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); }
});
