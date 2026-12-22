# Extend visual replies and save local views

This extends [ADR 0107](0107-compose-local-visual-replies.md) and supersedes
its four-level layout limit and reload behavior for explicitly saved views.
The existing provider eligibility, original messages, verification evidence,
Markdown fallback, and v1 card submission rules still apply.

## One bounded document

Keep the `cove_ui: 2` marker. Older documents work unchanged. An older client
can display the accompanying prose or fallback for an unfamiliar component.
The service admits at most 30 components in six levels within 32 KiB. It
applies the existing bounded delimiter repair before full validation.
Truncated output, unknown fields, duplicate keys, and invalid references
cannot mount controls. Streaming tracks complete tokens from a marked prefix
and restarts on replacement. Preview labels and bars are read-only.

Grid, Tabs, Accordion, Carousel and Stepper compose views. Paged groups
require two to eight titled children. Chart accepts line, radar, scatter,
heatmap and two-column Sankey data. A slider referenced by `minFrom` can
filter rows on the first plotted series. A chart with unusable series makes
the renderer fall back for the document. Data remains available as text.
Entry, number and plot motion respect reduced motion.

Formula uses a closed prefix expression language. See the
[guide](../../services/local-service/internal/interactive/visual-guide.txt)
and [example](../../packages/api-contract/fixtures/visual-studio.json).
The service validates arities, slider, formula and option references,
both conditional branches, cycles, a depth limit of six below the root
and at most 64 expression nodes per formula. The client indexes transitive
dependencies, memoizes leaves, and computes shared values once per snapshot.
Only the chosen branch runs. Undefined arithmetic renders as a dash. Input
strings never run as code.

## Revisions and deliberate sharing

A root `thread` can identify complete replacements in the same chat.
Consider only eligible selected answers. Load the latest twelve candidates
and the source, revalidate each through the service and require an exact
thread match. A version change only switches the displayed view. The original
answer and its JSON stay available. Editing keeps the chosen version in view.
Changes compares the authored text projection of two versions. Previous
provider history includes authored IDs and data for follow-up references.
Local values, side drafts, undo history and saved copies stay out of that
projection. Immersive mode can move a follow-up into the composer for review.

## Local lifetime

Schema 36 adds `visual_records`. Opening a view creates no record. A
version-one snapshot contains field edits and up to three named scenarios.
The service bounds state at 256 KiB and checks unique keys, nesting,
component IDs, control types and ranges against the saved document for
both current values and scenarios. The client checks the serialized fields,
component-specific slots and chart series before writing and restoring. Undo and redo history stays in memory
with at most 30 prior frames. Mutations compare revisions to reject stale
writers. A local edit retains its original revision across version changes.
When another window saves, the user can keep the draft or explicitly load
the new values. Pending side questions stay with their version. All routes use the existing local session and no-store responses.

- `/api/generations/{id}/visual-state` reads, saves or forgets a snapshot.
  A missing snapshot has revision zero. The generation owns the snapshot
  through a cascading foreign key. Forgetting preserves the open view.
- `/api/visual-apps` lists metadata or creates a named copy from an eligible
  saved generation. The service extracts only the validated document from
  the original reply. The copy contains the snapshot and can outlive its
  chat. `/api/visual-apps/{item}` reads, updates or deletes that copy.
  Opening it revalidates the document and disables chat and Canvas actions.
  This entry uses Cove's own renderer in Mini Apps. It grants no package
  permissions and starts no app code, provider call or background task.

Ordinary Markdown readers keep their local state and original lifetimes.
