# Share immutable Context Snapshot prefixes within each Conversation

This updates the storage of [Selected Answers](0015-use-a-selected-answer-for-comparison-context.md).
The [browser context endpoint](0021-read-authoritative-context-for-browser-inference.md)
and [branch ownership](0035-improve-model-selection-reading-and-edited-prompt-branches.md)
retain their existing behavior.

## Decision

Previously each Batch stored a fresh list of every prior Selected Answer.
A Conversation with 1,000 selected turns therefore stored 499,500 pairs of
identifiers. Schema 42 stores the 999 already frozen pairs once, in admission
order. The final selection stays editable until the next accepted Batch.

Each Conversation owns an append-only sequence of user Message and selected
Generation IDs. Admission appends newly frozen selections, freezes skipped
turns without appending them, and saves the new Batch's prefix length in
one SQLite transaction. A rejected turn rolls back all three operations.
A retry reads its original range. Text, image inputs and follow-up suggestions
use the same saved references. The draft preview orders frozen selections
before newly selected turns, even if the system clock moves backwards.

Each inherited turn in an edited branch gets new local identifiers and its
own prefix length within the branch. Deleting the source leaves the branch
intact. Deleting a Conversation removes its sequence along with its Batches.

The user Message index on Batches supports lookup of original attachment
and card inputs. Partial indexes cover unresolved and unfrozen choices.
The number of stored references grows linearly. Reading the full input for
inference still takes work proportional to the selected history.

## Upgrade and compatibility

Migration builds each sequence from frozen selections in the original
ordering. It compares every saved position and both IDs before removing
duplicate rows. An existing snapshot that differs, including a choice made
before schema 10 introduced freezing, keeps its exact private rows. Only
these snapshots use a null prefix length. Migration runs in the existing
upgrade transaction. SQLite can reuse freed pages without shrinking the file.

Older builds reject schema 42. Use a compatible [pre-upgrade backup](0118-back-up-and-restore-local-work.md)
to return to an older build. Restoring the older data with this build migrates
the working copy and keeps the original backup unchanged.
