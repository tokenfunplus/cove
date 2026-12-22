# Save Canvas versions and explicit memories

This extends [ADR 0032](0032-add-answer-tools-and-generation-measurements.md),
[ADR 0045](0045-add-projects-and-independent-context-snapshots.md) and
[ADR 0094](0094-keep-visual-replies-and-highlights-local.md). Explicitly saving
a copy supersedes the workbench's download-only retention rule. Unsent edits
and undo history stay in the window.

## Ownership

The authenticated Chat Surface uses the Chat service and SQLite schema 35.
Library items have a fixed personal or project scope. A canvas keeps the
current text and up to eleven earlier saves. Opening an old version populates
a draft. Saving it creates a new revision. Updates and deletes check the
revision in the same transaction. Memories keep only their current value.
Removing a project removes its library, including on dissolution. Both
actions check a separate token over the saved item IDs and revisions at
confirmation and in the deletion transaction. A concurrent save requires
fresh confirmation without changing the generation context revision. Clearing
conversation history retains independent library items. Older services
reject the upgraded database.

Saving a memory copies text only by explicit action. No automatic extraction
or retrieval runs. Adding a memory to the draft shows its scope, label and
text. The normal user message, context review, edits, exports, retries and
history rules then apply. Pausing, deleting or replacing the original
memory leaves those copies unchanged. A reopened canvas has no source chat.
Its revision requests use a fresh ungrouped conversation. A draft opened
directly from an answer keeps the existing source conversation behavior.

## Isolated requests

Temporary chat passes alternating text turns from a single dialog through
Chat's existing isolated local model execution path. The browser supplies
no endpoint, role, project, system prompt or tools. Chat checks the managed
local model, shares generation admission and cancellation, and retains no
conversation record. Closing the view aborts pending work.

## Presentation

Studio search uses the existing local search scope across projects with the
current archive choice. The sidebar keeps its ungrouped history filter.
The search shortcut opens Studio without leaving Focus. Canvas HTML preview
rebuilds an allowlist of text and layout elements with no attributes.

Blind comparison shuffles labels in the current window. Provider destinations
remain visible before sending. A vote stores a request identifier and a
model display label in this browser. It never sets a Selected Answer. Votes
can be reset separately. Drafting a challenge or differences makes the
included text visible for review. Combining passages changes the workbench
only. Decisions and reading positions use local references and offsets.
Chapter breaks use turn counts and time gaps. All of these actions work
without an additional generation.
