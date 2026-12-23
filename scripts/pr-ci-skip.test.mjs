import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const workflow = name => readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8");
const policy = workflow("pr-ci-skip");
const script = policy.split("        run: |\n")[1].replace(/^          /gm, "");
const head = "a".repeat(40);
const pull = { state: "open", head: { sha: head }, labels: [{ name: "skip-ci" }] };

// Exercise the exact runner script with a local stand-in for both GitHub API calls.
function verify({ action = "labeled", label = "skip-ci", role = "maintain", current = pull,
  attempt = "1", actor = "alex", senderType = "User", event = "pull_request" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "cove-pr-checks-"));
  try {
    const eventPath = join(dir, "event.json");
    const output = join(dir, "output");
    writeFileSync(output, "");
    writeFileSync(eventPath, JSON.stringify({
      action, label: { name: label }, sender: { login: "alex", type: senderType },
      pull_request: { number: 42, head: { sha: head } },
    }));
    const mock = `
      gh() {
        case "$*" in
          "api repos/example/cove/collaborators/alex/permission --jq .role_name") echo "$ROLE"; test -n "$ROLE" ;;
          "api repos/example/cove/pulls/42") echo "$CURRENT"; test -n "$CURRENT" ;;
          *) return 1 ;;
        esac
      }
    `;
    const result = spawnSync("bash", ["-eo", "pipefail", "-c", mock + script], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH, ROLE: role, CURRENT: current ? JSON.stringify(current) : "",
        GITHUB_ACTOR: actor, GITHUB_EVENT_NAME: event, GITHUB_RUN_ATTEMPT: attempt,
        GITHUB_REPOSITORY: "example/cove", GITHUB_EVENT_PATH: eventPath,
        GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(dir, "summary"),
      },
    });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, "utf8").trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("only a maintainer or admin applying skip-ci to the current PR head can opt out", () => {
  for (const role of ["maintain", "admin"]) assert.equal(verify({ role }), "skip=true");
  for (const role of ["write", "triage", "read", "none", ""]) assert.equal(verify({ role }), "");
  for (const options of [{ actor: "other" }, { senderType: "Bot" }, { current: null },
    { current: { ...pull, labels: [] } }, { current: { ...pull, state: "closed" } },
    { current: { ...pull, head: { sha: "b".repeat(40) } } }]) {
    assert.equal(verify(options), "", JSON.stringify(options));
  }
});

test("new commits, label changes, reruns, main and scheduled events run checks", () => {
  for (const options of [{ action: "synchronize" }, { action: "unlabeled" }, { action: "opened" },
    { action: "reopened" }, { label: "other" }, { attempt: "2" }, { event: "push" }, { event: "schedule" }]) {
    assert.equal(verify(options), "", JSON.stringify(options));
  }
});

test("both workflows preserve every required job name and default to running on a missing authorization", () => {
  const rules = JSON.parse(readFileSync(new URL("../.github/rulesets/main.json", import.meta.url)));
  const required = rules.rules.find(rule => rule.type === "required_status_checks").parameters.required_status_checks;
  const checks = [];
  for (const file of ["ci", "codeql"]) {
    const source = workflow(file);
    assert.match(source, /types: \[opened, synchronize, reopened, labeled, unlabeled\]/);
    assert.match(source, /uses: \.\/\.github\/workflows\/pr-ci-skip\.yml/);
    for (const [, id, body] of source.split("\njobs:\n")[1].matchAll(/^  ([\w-]+):\n((?:    .*\n)+)/gm)) {
      if (id === "skip-request") continue;
      checks.push(body.match(/^    name: (.+)$/m)?.[1] ?? id);
      assert.match(body, /needs: skip-request/);
      assert.match(body, /!cancelled\(\) && \(needs.skip-request.result != 'success' \|\| needs.skip-request.outputs.skip != 'true'\)/);
    }
  }
  assert.deepEqual(checks.sort(), required.map(check => check.context).sort());
});
