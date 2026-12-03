# Browser Mini App runtime Spike

This developer harness implements P0 of the
[refactor plan](mini-app-runtime-refactor-plan.md), following
[ADR 0074](adr/0074-run-app-owned-mini-app-interfaces.md). The developer preview
is a separate tool, not part of Launcher startup. The normal Local Service now
reuses these foundations for the installed browser App surface described in the
[author workflow](browser-app-workflow.md). Core Chat schema migrations remain
unchanged; the legacy declarative App endpoints are retired in normal startup.

This proves runtime foundations only. The product acceptance target is the
CoveWeb-prompt-to-personal-App workflow in a supported Cove build; a successful
Tarot preview does not complete that author workflow.

## Start a preview

Build web assets before compiling runnable tools, then build the separate Spike:

```sh
make build-web
cd services/local-service
../../scripts/go build -o ../../.artifacts/runtime-spike/coveapp-spike ./cmd/coveapp-spike
cd ../..
```

Use a dedicated temporary data directory and an explicitly chosen App directory.
The harness rejects unrelated nonempty directories; its marker permits restart
of an existing preview:

```sh
export COVE_DATA_DIR="$(mktemp -d -t cove-browser-runtime)"
.artifacts/runtime-spike/coveapp-spike \
  --app-dir ../cove-apps/apps/examples/pocket-tarot/versions/0.1.0/package \
  --data-dir "$COVE_DATA_DIR" \
  --model-endpoint http://127.0.0.1:8080/v1
```

The endpoint must be numeric loopback, without credentials. No Provider Keys
are read from the user's Cove configuration. Use `--model-id` when needed;
otherwise the first listed endpoint model is selected. Requests retain the
ordinary Chat lifecycle and require trusted input/destination review per call.
This tests the compatible local-endpoint path, not Cove-managed model admission.

For a UI/transport simulation, replace `--model-endpoint ...` with `--simulate`.
The host and output explicitly label simulation; it does not prove real model
quality. A preview opens the default browser. For isolated local automation,
`--no-open --launch-file PATH` writes a private one-time launch descriptor. Never
share or commit that file. App code never receives its launch/session tokens.

## Current contract

A directory has `manifest.json`, an HTML entry and local resources. The temporary
format is `cove.browser-app/1`; it shares the public browser App v1
contract. The manifest declares publisher, app, name, version, entry and optional
`ai.generate`. Loading snapshots resources, rejects symlinks/unsafe paths and
limits file count/bytes. There is no ZIP installer or update system in P0.

Load `/cove-sdk.js` before App JavaScript. Supported methods are:

- `sql.query(sql, params)`: returns rows as objects.
- `sql.execute(sql, params)`: returns changes and lastInsertId.
- `sql.transaction([{sql, params}, ...])`: one bounded transaction.
- `sql.migrate([[{sql, params}, ...], ...])`: atomic, append-only migration steps.
- `ai.generate(prompt)`: review, run and return the final model text.
- `ai.cancel()`: cancel the preview instance's current task.

Parameter values are scalars. App SQL cannot issue PRAGMA, transaction-control,
ATTACH, VACUUM, extension loading, virtual tables or triggers. The initial
trusted-code guardrails are not a hostile-SQL sandbox. Each instance uses its
own database and App-only driver. Limits are initialized on every acquisition,
including reopened connections. Backup/restore uses SQLite's Backup API. Restore
increments the generation and remounts the App; stale requests are rejected.

The shell and App resources have separate CSP policies. The App has both an
iframe sandbox and a response sandbox, explicit private resource paths and no
network permission. Module/resource CORS applies only to package files and the
SDK. WebRTC and browser process availability remain documented residual risks.

## Verification

Run focused Go tests and the disposable Chrome workflow:

```sh
cd services/local-service
../../scripts/go test -race ./internal/appruntime ./internal/persistence
cd ../..
node scripts/test-app-runtime-spike.mjs
COVE_SPIKE_MODEL_ENDPOINT=http://127.0.0.1:8080/v1 \
  node scripts/test-app-runtime-spike.mjs
```

The browser workflow uses its own Chrome profile and temporary data directory.
It checks independent flips, persistence, trusted review, backups, stale
requests, CSP probes and restart recovery. Screenshots/results stay under
`.artifacts/runtime-spike/`; attach selected evidence to a PR rather than Git.

Browser checks establish UI, persistence and task transport, not interpretation
quality. Manually verify coverage of all supplied cards and correct positions.
Small models can ignore these instructions; App-level output validation and
model selection must pass before official App acceptance.

Manual Chat actions, draft handoffs, full themes, folder/ZIP installation UI,
updates and Safari acceptance belong to P1. P0 uses no Tarot-specific host code.
The original Tarot example source lives in CoveWeb and remains unpublished.
