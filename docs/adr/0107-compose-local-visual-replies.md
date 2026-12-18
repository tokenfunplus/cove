# Compose local visual replies with a bounded data language

[ADR 0108](0108-extend-visual-replies-and-save-local-views.md) updates the
layout depth and the lifetime of explicitly saved views.

This extends [ADR 0066](0066-normalize-model-ui-and-bound-chat-overhead.md),
[ADR 0067](0067-preserve-chat-prose-and-bound-model-json-repair.md),
[ADR 0068](0068-keep-card-previews-local-and-admission-consistent.md) and
[ADR 0106](0106-review-chat-suggestions-before-sharing.md). It supersedes
the Markdown-only renderer and instruction policy in
[ADR 0094](0094-keep-visual-replies-and-highlights-local.md) for eligible turns.

## Admission

Explore still fills a visible, editable prompt. Eligible main Chat requests
and matching local previews can set the optional `visual_replies` hint
alongside `interactive`. The service appends a short
[component guide](../../services/local-service/internal/interactive/visual-guide.txt)
to the system instructions when both hints apply. The guide increases input
size and shares the usual context limit. It adds no extra model turn.

The existing single-target, model capability and Mini App checks apply.
Quick Panel, focus mode, web search and disabled visual replies omit the
new hint in the client. The original generation's system prompt records the
guide marker. Retry follows the original batch preference and rechecks model
eligibility. Both current and frozen provider histories use the selected
generation's original eligibility for visual projection.

## Document

A model can return prose and one fenced `cove-ui` document. The existing
marked JSON framing rules also apply. Bare roots must put the marker first.
A minimal linked example follows.

```cove-ui
{
  "cove_ui": 2,
  "title": "Trip",
  "fallback": "Room and meals cost USD 85 against a USD 80 limit.",
  "children": [
    {"type":"Slider","id":"cap","label":"Spending limit","min":50,"max":150,"value":80},
    {"type":"BudgetPlanner","id":"plan","currency":"USD","limitFrom":"cap",
     "items":[{"label":"Room","amount":60},{"label":"Meals","amount":25}]},
    {"type":"Metric","label":"Remaining","source":"plan","field":"remaining"},
    {"type":"Chart","source":"plan"},
    {"type":"Action","action":"fit","target":"plan"}
  ]
}
```

The root may be a component or an implicit Stack. Documents are limited
to 32 KiB, 30 nodes and four component levels. The service checks duplicate
keys, unique IDs, allowed properties, shapes, amounts, limits and typed
references. It assigns stable internal IDs to unnamed nodes. Only explicit
IDs are addressable. Layouts cannot introduce recursive data dependencies.
No model-authored code, URL handlers, arbitrary expressions or style rules
are evaluated. Field values and cell text are inert.

- Stack, Card and responsive Columns compose views. Form groups TextInput,
  Select and Slider controls. Text and Letter show static content.
- BudgetPlanner can read a Slider limit. Its Chart and Metric views track
  edits. Metric can also display a field value or a Projectile measurement.
- Chart, Timeline, Itinerary, DecisionMatrix, RecipeScaler and StudyDeck
  accept structured rows. Ideas, Agenda, Flow and Projectile use their
  own data shapes. Chart series and ingredient parsing must also pass
  renderer checks. The full view falls back if any component is unsupported.
- Action can set a Slider, fit a budget proportionally in cents, reset an
  editable component, prepare a follow-up or add a snapshot to Canvas.
  Buttons use application-owned labels. A follow-up goes to the visible
  composer. Canvas opens an editable draft. Sending or saving takes another
  explicit action.

## Lifecycle and compatibility

Streaming shows a read-only preview with bounded labels and provisional
budget bars. It never mounts partial controls. The Local Service validates
the completed original answer on the existing interactive-card POST.
A visual response contains `generation_id` and `visual`. No database run,
revision, write or continuation is created. The v1 compact language and
canonical card versions keep their existing persistence and validation.

Edits stay in the mounted view. Reloading restores the model's original
values. The existing explicit highlight action stores an offset reference
to a visible idea title. Provider history retains surrounding prose and a
bounded projection of the original data. Local edits and actions stay out
of history unless the user includes their result in a sent draft. Raw
messages, exports and verification evidence retain the original bytes.

Ordinary Markdown still uses the existing local readers. Invalid documents
retain surrounding prose, readable fallback when available and an escaped
source disclosure. Turning off visual replies renders saved v2 documents
as text. The [shared fixture](../../packages/api-contract/fixtures/visual-reply.json)
exercises service validation, browser routing, linked controls, local reset
and explicit export. Scripted provider checks measure rendering and
interaction. Model adherence remains provider-dependent.
