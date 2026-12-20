import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { requirements, verifyTaskApps } from "./check-task-apps.mjs";

test("release requires the reviewed stable task packages and their actions", () => {
  const releases = requirements.map(([publisher, app, version, name, digest]) => ({
    manifest: { publisher, app, version, actions: [{ name }] },
    channel: "stable",
    digest,
  }));
  assert.equal(releases.length, 5);
  verifyTaskApps({ releases });
  for (const bad of [
    { digest: "changed" },
    { channel: "preview" },
    { manifest: { ...releases[0].manifest, actions: [] } },
  ]) {
    assert.throws(
      () => verifyTaskApps({ releases: [{ ...releases[0], ...bad }, ...releases.slice(1)] }),
      /Missing or changed/,
    );
  }
  assert.throws(() => verifyTaskApps({ releases: releases.slice(0, 2) }), /receipt-ledger/);
});

test("tag builds enforce signing and check the artifacts before drafting", () => {
  const workflow = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8");
  assert.match(workflow, /COVE_REQUIRE_NOTARIZATION: .*github\.event_name == 'push' && '1'/);
  assert.match(
    workflow,
    /check-task-apps\.mjs[\s\S]+verify-macos-distribution\.sh[\s\S]+gh release create/,
  );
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
