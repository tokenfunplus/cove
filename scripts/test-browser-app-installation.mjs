// Exercise the packaged normal service, not the developer preview. No model,
// private user data, or external website is needed by this portable CI check.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

const temporary = await mkdtemp(
  path.join(os.tmpdir(), "cove-browser-install-"),
);
const service = spawn(
  process.argv[2] ?? ".artifacts/cove-local-service",
  ["--data-dir", temporary, "--port", "19530", "--control-token", randomUUID()],
  {
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, COVE_DATA_DIR: temporary },
  },
);
let ended = false;
const terminated = new Promise(resolve => {
  service.once("exit", () => { ended=true;resolve(); });
  service.once("error", () => { ended=true;resolve(); });
});
try {
  const lines = createInterface({ input: service.stdout });
  const ready = JSON.parse(
    (
      await Promise.race([
        once(lines, "line", { signal: AbortSignal.timeout(15000) }),
        once(service, "exit").then(() => {
          throw new Error(
            "The service exited before issuing a launch descriptor",
          );
        }),
      ])
    )[0],
  );
  const launch = await fetch(
    ready.url + "/launch?token=" + encodeURIComponent(ready.launch_token),
    { redirect: "manual" },
  );
  assert.equal(launch.status, 303);
  const token = new URLSearchParams(
    launch.headers.get("location").split("#")[1],
  ).get("cove-session");
  const sessionHeaders = { "X-Cove-Session-Token": token };
  const session = await (
    await fetch(ready.url + "/api/session", { headers: sessionHeaders })
  ).json();
  const headers = {
    ...sessionHeaders,
    "X-Cove-CSRF-Token": session.csrf_token,
    Origin: ready.url,
  };
  async function call(
    route,
    body,
    expected = 200,
    method = body === undefined ? "GET" : "POST",
  ) {
    const response = await fetch(ready.url + route, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, expected, route);
    return response.json();
  }
  const listing = await call("/api/browser-apps");
  assert.equal(listing.enabled, true);
  assert.equal(listing.apps.length, 0);
  async function install(version, target = "") {
    const form = new FormData();
    const manifest = {
      format: "cove.browser-app/1",
      publisher: "acceptance",
      app: "notes",
      name: "Acceptance Notes",
      version,
      entry: "index.html",
      capabilities: [],
    };
    form.set(
      "file:manifest.json",
      new Blob([JSON.stringify(manifest)]),
      "manifest.json",
    );
    form.set(
      "file:index.html",
      new Blob(["<!doctype html><title>Acceptance Notes</title>"]),
      "index.html",
    );
    const response = await fetch(ready.url + "/api/browser-apps/import", {
      method: "POST",
      headers,
      body: form,
    });
    assert.equal(response.status, 200);
    const preview = await response.json();
    return call("/api/browser-apps/install", {
      preview: preview.id,
      target,
      name: "Acceptance Notes",
      grants: [],
    });
  }
  const first = await install("1.0.0"),
    second = await install("1.0.0");
  const route = (app) => "/api/browser-apps/instances/" + app.id;
  const rpc = (app, method, params = {}) =>
    call(route(app) + "/rpc", {
      generation: app.generation,
      method,
      ...params,
    });
  const steps = [[{ sql: "CREATE TABLE notes(text TEXT)" }]];
  await rpc(first, "sql.migrate", { steps });
  await rpc(second, "sql.migrate", { steps });
  await rpc(first, "sql.execute", {
    statement: { sql: "INSERT INTO notes VALUES(?)", params: ["preserved"] },
  });
  const resource = await fetch(
    ready.url + "/browser-app-assets/" + first.releaseId + "/index.html",
  );
  assert.equal(resource.status, 200);
  assert.match(
    resource.headers.get("content-security-policy"),
    /sandbox allow-scripts;/,
  );
  assert.match(
    resource.headers.get("content-security-policy"),
    /connect-src 'none'/,
  );
  const blocked = await fetch(ready.url + route(first) + "/rpc", {
    method: "POST",
    headers: { ...headers, Origin: "null", "Content-Type": "application/json" },
    body: JSON.stringify({
      generation: first.generation,
      method: "sql.query",
      statement: { sql: "SELECT 1" },
    }),
  });
  assert.equal(blocked.status, 403);
  const updated = await install("1.1.0", first.id);
  await call(
    route(first) + "/rpc",
    {
      generation: first.generation,
      method: "sql.query",
      statement: { sql: "SELECT * FROM notes" },
    },
    409,
  );
  await rpc(updated, "sql.migrate", {
    steps: [
      ...steps,
      [{ sql: "ALTER TABLE notes ADD COLUMN label TEXT DEFAULT ''" }],
    ],
  });
  assert.equal(
    (
      await rpc(updated, "sql.query", {
        statement: { sql: "SELECT * FROM notes" },
      })
    ).rows[0].text,
    "preserved",
  );
  assert.equal(
    (
      (
        await rpc(second, "sql.query", {
          statement: { sql: "SELECT * FROM notes" },
        })
      ).rows ?? []
    ).length,
    0,
  );
  const backup = await fetch(ready.url + route(updated) + "?export=database", {
    headers: sessionHeaders,
  });
  assert.equal(backup.status, 200);
  assert.equal(
    Buffer.from(await backup.arrayBuffer())
      .subarray(0, 15)
      .toString(),
    "SQLite format 3",
  );
  await call(route(second), undefined, 200, "DELETE");
  assert.deepEqual((await call("/api/browser-apps")).apps.map(app=>app.id),[first.id]);
  console.log(
    "Normal browser App installation passed: permissions, isolation, CSP, stale generations, update preservation, database export and scoped deletion.",
  );
} finally {
  try {
    if (!ended) service.kill("SIGTERM");
    let timer;
    try { await Promise.race([terminated,new Promise(resolve=>{timer=setTimeout(resolve,10000)})]); }
    finally { clearTimeout(timer); }
  } finally { await rm(temporary, { recursive: true, force: true }); }
}
