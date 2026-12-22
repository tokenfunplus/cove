import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { appSteps, readyCopies, targets } from "../apps/web/src/components/tasks/task-capabilities.ts";
import { prepareFields } from "../apps/web/src/components/tasks/fields.ts";

// Exercise the host contract without requiring an App repository or a store.
// This independent schema also catches accidental field or action renames.
const contracts = {
  receipt: [
    "receipt.add",
    { merchant: 120, date: 10, amount: 16, currency: 3 },
    { category: 70, notes: 600 },
  ],
  reading: ["inbox.add", { title: 180 }, { url: 1000, passage: 2400, note: 3000 }],
  calendar: ["schedule.prepare", { title: 96, date: 10, time: 5, minutes: 3 }],
  japanese: ["review.addQuestion", { question: 4096, answer: 4096 }],
  calculate: ["sheets.prepare", { description: 2000 }],
};

test("all reviewed actions have an independent contract", () => {
  assert.deepEqual(appSteps.toSorted(), Object.keys(contracts).toSorted());
});

for (const [step, [name, required, optional]] of Object.entries(contracts)) {
  test("route " + step + " by capability across publishers and versions", () => {
    const limits = { ...required, ...optional };
    const properties = Object.fromEntries(
      Object.entries(limits).map(([key, maxLength]) => [key, { type: "string", maxLength }]),
    );
    const schema = { type: "object", properties, required: Object.keys(required) };
    const app = (id, changes, action = name) => ({
      id,
      name: "Workspace",
      enabled: true,
      manifest: {
        publisher: "publisher-" + id,
        app: "workspace-" + id,
        version: id + ".2.3",
        actions: [{ name: action, inputSchema: { ...schema, ...changes } }],
      },
    });
    const first = app("1");
    const second = app("2");
    const key = schema.required[0];
    const change = (field) => app("3", { properties: { ...properties, [key]: field } });
    assert.deepEqual(targets[step].limits, limits);
    assert.deepEqual(Object.keys(prepareFields(step, "Example")).sort(), Object.keys(properties).sort());
    assert.deepEqual(readyCopies([], step), []);
    assert.deepEqual(
      readyCopies(
        [
          { ...first, enabled: false },
          app("4", {}, "unrelated.add"),
          app("5", { properties: {} }),
          app("6", { required: [...schema.required, "account"] }),
          change({ type: "integer" }),
          change({ type: "string", enum: ["fixed"] }),
          change({ type: "string", maxLength: limits[key] - 1 }),
          change({ type: "string", minLength: 2 }),
          first,
          second,
        ],
        step,
      ),
      [first, second],
    );
  });
}

test("tag builds enforce signing and check the artifacts before drafting", () => {
  const workflow = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8");
  assert.match(workflow, /COVE_REQUIRE_NOTARIZATION: .*github\.event_name == 'push' && '1'/);
  assert.doesNotMatch(workflow, /COVE_APPS_READ_TOKEN|tokenfunplus\/cove-apps|check-task-apps/);
  assert.match(workflow, /make check test[\s\S]+verify-macos-distribution\.sh[\s\S]+gh release create/);
});

test(
  "offline backup preserves attachments, refuses open data, tampering, links and overwrites",
  {
    skip: process.platform !== "darwin",
  },
  () => {
    const result = spawnSync(
      "python3",
      [
        "-c",
        String.raw`
import os, sqlite3, subprocess, sys, tempfile
from pathlib import Path
def check(ok, *args):
    result = subprocess.run([sys.executable, "scripts/cove-backup.py", *args], capture_output=True)
    assert (result.returncode == 0) == ok, result.stderr
with tempfile.TemporaryDirectory() as folder:
    root=Path(folder)
    original, backup, restored = root/"source", root/"backup", root/"restored"
    original.mkdir()
    db=sqlite3.connect(original/"cove.sqlite")
    db.execute("PRAGMA user_version=37")
    db.close()
    (original/"nested").mkdir()
    file=original/"nested"/"example"
    file.write_bytes(b"test")
    with file.open("rb") as opened:
        check(False,"create",original,backup)
    link=original/"link"
    link.symlink_to(file)
    check(False,"create",original,backup)
    link.unlink()
    check(False,"create",original,original/"backup")
    check(True,"create",original,backup)
    check(True,"verify",backup)
    check(False,"restore",backup,original)
    check(True,"restore",backup,restored)
    assert (restored/"nested"/"example").read_bytes() == b"test"
    assert (backup.stat().st_mode & 0o077) == 0
    (backup/"data"/"nested"/"example").write_bytes(b"modified")
    check(False,"verify",backup)
    check(False,"restore",backup,root/"invalid")
    assert not (root/"invalid").exists()
`,
      ],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
  },
);
