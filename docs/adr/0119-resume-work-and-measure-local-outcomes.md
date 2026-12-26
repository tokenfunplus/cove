# Resume work and measure local outcomes

This extends [setup](0091-guide-chat-setup-and-show-delivery.md),
[the composer](0093-center-chat-controls-on-the-composer.md) and
[reviewed suggestions](0106-review-chat-suggestions-before-sharing.md).
It supersedes the vote storage scope in [ADR 0105](0105-save-canvas-versions-and-explicit-memories.md).
No published package or SQLite schema changes are required.

## Getting started and resuming work

Load the sample and illustrated starters on demand. The sample is local arithmetic.
The Local Service returns a writing suggestion based on installed physical memory,
without publishing memory size. Prefer a ready installed model or an in-progress
download. Offer a smaller artifact, coding or image input when supported.
Installation, use, and selecting a server are distinct decisions.

Studio opens Recent work. Project lists request active conversations for that
project. Filter the library, conversation list and draft to the current scope.
Personal Recent work excludes project conversations and drafts of unknown scope. Reopening a draft
preserves unsaved text. Personal Recent work shows pending App tasks and
saved summaries for enabled copies. Project views skip this activity query.
Selecting a memory opens its editor. The user decides
whether to add it to a prompt. Search retains its keyboard shortcut.

At 5,000 turns or more, Full text loads an explicit, disposable snapshot of
the saved message bodies in blocks of 100. Browser Find and selection can
reach the entire text without creating one rich component tree per message.
Closing restores the existing compact reading view. The transcript omits
interactive controls, separate reasoning and attachments. Use the original
messages or export for these. Shorter chats retain the rich Full history mode.

## Personal model evaluation

Keep each pick's existing request key and display name. A companion entry
records task category, eligible connection and model identifiers, labels,
winner index, elapsed milliseconds and estimated USD where measurable.
Never persist prompt or response text here. Group by task and the unordered
set of eligible pairs. An unavailable metric contributes no measurement.
Each average shows its own sample count. Older votes remain in totals.
Reset removes both entries. A saved combination is an explicit preference
and does not select a recipient, trigger a request or change the chosen answer.

## Mini App boundaries

The import review may display bounded plain text from a package's
`sample.json`. It does not mount the App. The host offers to save a reviewed
`library.resume` result as a caption in the copy registry. The status API
returns this text for My apps. Normal app descriptions omit it. Captions are
snapshots. Updates, disablement, database replacement, recovery and removal
discard them. Existing backups may contain earlier captions.

Sharing a manual action result opens a review in the Chat panel. The user
chooses an enabled text panel, reviews the exact text and confirms the switch.
Recheck both copies, generations and settings revisions before switching.
Reopening the source panel cancels pending transfer approval.
Deliver the selection as a passage through the existing suggested text contract.
The host neither submits it to Chat nor invokes an action on the receiving App.
The recipient controls its own handling after delivery.

## Optional local study

The default is off. Start a study before setup to include onboarding time.
The timer stops at the first observed completed answer with a saved message.
Count comparisons with two or more such answers and at most one successful
next turn per comparison, in the same window before reload. In-flight IDs
remain in memory. Navigation and reload can leave an observation incomplete.

An observer records elapsed seconds and a fixed outcome for each test,
including missed follow-ups. Completion counts include failed and missed
attempts in the denominator. A return requires a second completion on a later
24-hour study day within seven days of the first. This is a single-browser
study, not a population estimate. Stop ends collection. Delete removes the
study. No reports leave the browser.

Use the same fixtures for every tested model and record outcomes independently.

| Check | Passing observation |
| --- | --- |
| Local extraction | All required fields match the reviewed source, including units and decimals. |
| Citation matches source | Every cited passage opens the correct document and supports the associated claim. |
| Restore across versions | A disposable older copy opens after migration with the expected project policy, chat, App rows and photos. |
| Mini Apps | Complete one predefined task per App. Repeat with new input on another study day. Include missing visits. |

For repeatable latency and heap checks use the [development guide](../development.md).
Record machine and build separately. Report distributions and sample counts,
and distinguish a completed reply from a human judgment of usefulness.
