# Mini App import and settings plan

Keep the package format, SDK, signer checks, installation payload, stored data and model admission rules defined by [ADR 0074](adr/0074-run-app-owned-mini-app-interfaces.md) and [ADR 0075](adr/0075-pin-browser-app-update-signers.md). Keep the Launcher handoff and the existing manual update flow.

## Changes and acceptance criteria

1. Give the runtime ownership of an import review from staging through installation. Bind the reviewed copies to that preview. Inside the existing change lock, compare the selected copy's revision, generation and release before writing a release or backup. A conflict returns HTTP 409 and asks the user to reopen the package. An unrelated copy changing must not block the update.
2. Release the package when the user dismisses a review or leaves the page. Add an authenticated, idempotent deletion operation for the owning Browser Session. Keep the eight-preview cap and ten-minute expiry for lost clients. Check that another session cannot discard a review, that cancelling eight times leaves capacity, and that navigation cannot cancel a submitted install.
3. Reuse Chat's Provider queries in App settings under [ADR 0026](adr/0026-reuse-authorized-keychain-reads-without-passive-retries.md). Check that a denied catalog read does not repeat on focus or reconnect, an explicit retry works, and disabled AI access skips catalog discovery.

## Review and rollout

- Re-reading a review must never authorize an older dialog against newer settings. Check native transfer, multiple copies, same-version installs, rejected updates, retained data and recovery.
- Exercise slow uploads, route changes and failed installs. Cleanup is best effort and must never remove installed data. Keep the current timeout when a client disappears without sending cleanup.
- Run repository checks, the production web build, SDK and contract tests, web tests and Go race tests. Record unavailable platform checks in the PR. Revert the code to roll back. No data conversion is needed.
- Evaluate lock partitioning, task cancellation changes and release cleanup separately. Each needs its own concurrency or recovery tests before rollout.
