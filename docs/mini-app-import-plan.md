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

## Phase 2 — Frame, RPC and SDK contract

Ship this as a separate commit on the same branch. Keep the public SDK, author declarations, manifest, host version, wire names, message shapes, model admission, storage and signing unchanged. Follow [ADR 0076](adr/0076-open-app-workspaces-beside-chat.md), [ADR 0077](adr/0077-version-app-author-kits-and-initialize-sdk-context.md), [ADR 0079](adr/0079-add-user-mediated-app-host-tools.md), [ADR 0084](adr/0084-follow-chat-models-in-mini-apps.md) and [ADR 0085](adr/0085-open-mini-apps-in-the-chrome-side-panel.md).

1. Pin current frame behavior with tests. Include wrong source and origin, duplicate IDs, capacity, replacement documents, late responses and retry after failure.
2. Centralize installed-host routing, availability, tool input keys and Local Service request rules. Check method coverage against the actual host SDK, author declarations and developer preview. Keep Chrome-only methods separate. Host-only operations must never appear in the public method list.
3. Extract the request dispatcher and model task observer. Keep the existing 32-request ceiling, 64 requests per second, approval checks, local-only target policy and error envelopes. Stop observing discarded documents without cancelling or retrying admitted work.
4. Separate frame lifecycle, context publication and action controls from rendering. Verify that resizing, theme changes and ordinary rerenders retain the same frame. Preserve the lifetime of hidden action controls, document-bound handoffs, inline restrictions, action deadlines and activity leases.

### Compatibility review and release checks

Method availability is independent of grants. Keep App tool inputs separate from the trusted service payload. For example, a file save takes text and a filename, while the corresponding admission request takes neither. Retain legacy optional document IDs and the required ID for local generation. Keep Go authorization independent. Do not require a new SDK download, rebuild of existing Apps or changes in sibling repositories.

Run focused tests before and after extraction, repository checks, production builds, contract, script, web and Go race suites, and browser acceptance for installed Apps and preview. Verify the combined PR in CI including macOS packaging. If a regression appears, the Phase 2 commit can be reverted independently of the import fixes.
