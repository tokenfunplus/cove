# Review chat suggestions before sharing

This extends [ADR 0035](0035-improve-model-selection-reading-and-edited-prompt-branches.md)
and [ADR 0094](0094-keep-visual-replies-and-highlights-local.md). It supersedes
the restriction on extracting a suggested preference in
[ADR 0105](0105-save-canvas-versions-and-explicit-memories.md) while the
Memory panel is open. Saving, searching and adding memory still require
separate actions.

## Local review

- The visual replies setting controls local renderers for bounded Markdown
  tables, directed steps and an ideal projectile example. They preserve the
  original answer. Editable itineraries, recipe quantities, review cards and
  weighted comparisons require matching prompts and headers. Changes stay in
  the view until copied, added to Canvas or used in a draft. Budget reductions
  distribute the limit proportionally in cents. Itinerary sorting only uses
  explicit 24-hour times within each date. Equal-valued criteria have no weight.
- Review context estimates text tokens from character classes. Per-model
  budgets and costs use available catalog metadata or saved manual rates.
  Compaction creates an editable, extractive draft in a separate chat.
  Pinning and excluding messages apply to that preview only. System instructions
  are excluded from the draft. Use the original submitted questions instead of
  the expanded source text sent to the Provider. A project-v1 preview includes
  `selected_generation_ids` in history order from the same context read.
  Match these IDs to saved answers and copy their prose so cited web snapshots,
  reasoning and interactive payloads stay out of portable drafts. Skip compaction
  for older previews without IDs, mismatched selections, projects and pending
  attachments.
- Studio shows the visible family of an edited prompt. A preferred path is
  a browser-local marker. Comparing paths loads the other chat on demand.
  Combining answers edits a draft. The current answer selection remains intact.
- During a single-model text reply, Send next authorizes one more request
  after a confirmed completion. Redirect requires a confirmed stop and
  reissues the prompt in a new branch with its saved context. The Provider
  can charge for both requests. Stop and revise keeps available partial text
  in the window. The queue does not persist or retry. A hidden window,
  hidden Chat Surface, navigation confirmation, changed destination or
  uncertain completion prevents automatic submission. Unsent steering notes
  share the draft navigation warning. For a queued request the client supplies the originating
  Generation ID and Provider Profile update time in the optional `steering`
  field. Chat checks the resolved profile revision. Persistence checks the
  latest attempt and disposition inside the admission transaction before
  starting a new turn or creating a branch. A repeated client request ID still
  returns the original admitted batch.
- Memory can suggest saving a sentence from the current draft. Find related
  searches up to 64 recent active memories in the personal and current project
  scopes. A ready, installed local embedding model scores short excerpts under
  the retrieval lease. A keyword fallback works offline without a model.
  No automatic downloads or background retrieval run. Results contain IDs
  and the model name. Adding a suggestion rechecks its revision and scope.
  Optional browser-local source references contain IDs only.
- Reading room uses the existing highlight and side-question actions.
  Repeated passages keep distinct original offsets. Annotations open in Canvas.
  The original answer remains unchanged. Local read aloud can be paused during
  preparation. Passage progress reflects playback, independent of synthesis.
- Arena compares visible answer text locally. It flags matching lines with
  differing numbers for review, without assigning correctness. Combining
  passages can include model names when explicitly selected. Blind comparisons
  also hide answer excerpts in the outline and timeline until reveal.
- Personal insights aggregate completed attempts over 84 local calendar
  days. Branch copies are excluded. Missing measurements remain unknown.
  Rate estimates are illustrative and do not represent historical invoices.
  A local usage comparison requires a priced reference model.
- Continuum varies with local time. Decorative motion follows the chat
  preference, system reduced motion and focus mode.

## Compatibility and checks

The authenticated, non-cacheable endpoints are GET /api/studio/branches,
GET /api/studio/insights and POST /api/chat-library/related. They do not
change the SQLite schema or stored generation snapshots. Temporary chat
has no access to these memory suggestions. The web bundle and Local Service
should ship together.

Check history performance with 500 synthetic question and answer pairs.
Measure the interval from each text insertion to the second animation frame
in the same foreground browser before and after a change. Include the first
keystroke, verify final draft text and report the median separately from
initial mount. Long streams reuse complete plain-text groups. Fences, TeX and
ambiguous syntax stay together and the final answer uses the complete parser.
