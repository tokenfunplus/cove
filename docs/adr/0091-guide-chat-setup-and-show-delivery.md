# Guide Chat setup and show delivery before sending

Extend ADRs 0035, 0043, 0044, 0053, 0059, 0071 and 0087.

An empty workspace offers managed installation, cloud presets and loopback
server presets. Installation alone never selects a target. Explicit local use
or successful initial Provider setup can start one empty conversation if the
workspace is still active. Provider validation may send a fixed connection
test. It never submits the user's draft or conversation history.

The Chat picker identifies a model by the pair of Provider ID and model ID.
Display names and endpoints are descriptive. Comparisons preserve target order.
Selecting an answer controls future context independently of selecting recipients.
The composer keeps draft text editable while a catalog is unavailable. Recovery
requires a user choice. Only managed models satisfy the local-only restriction.
Quick Panel shortcuts edit an in-memory draft, including text brought in by
macOS. Opening the saved conversation in a browser leaves the draft in the panel.

While a reply choice or skip is saving, the composer accepts edits and waits
for the context to refresh before allowing another submission. Storage checks
the batch state and frozen flag again when writing a skip.

When web search is on, the composer sends the displayed search provider and
per-model request limit as an optional `expected_web_search` object on the
generation request. Chat compares them with the policy it will use for the
attempt. A mismatch returns HTTP 409 with `web_search_changed` before generation
begins. The browser reloads search settings and preserves the draft for review.
Older clients can omit the expectation. It cannot override the service policy
or change search settings for a retry.

The authenticated Launcher model-task response adds a boolean `working` from
Chat's existing active-generation check. It carries no conversation identifiers,
message content or keys. The Launcher accepts older responses without this field
and clears activity when the service changes. Chat retains lifecycle ownership.
No storage migration or new external request is required for this status.
