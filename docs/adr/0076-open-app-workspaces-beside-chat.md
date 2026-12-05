# Open App workspaces beside Chat

Date: 2026-11-30

This extends ADR 0074. The same installed browser App can run in a resizable
right-hand Chat panel or at `/apps/INSTANCE_ID`. The host supplies dimensions,
surface and theme through its SDK; layout and business rules remain App-owned.
The panel takes over the workspace on narrow screens or explicit expansion.
It shares the existing secondary workspace area with Answer tools rather than
adding another column. Resizing and expansion retain the frame. Closing it
unloads the view; SQL remains the persistence contract.

The composer offers up to five searchable installed-copy suggestions after `@`.
Choosing a copy opens it and consumes the typed mention fragment. It does not
automatically send App data, documentation, capabilities or secrets to a model.
The user explicitly attaches selected data with the existing SDK or manual
actions; bounded reference text remains editable before sending. The opening
conversation binds the destination. A late result cannot append to a different
conversation, and busy destinations reject handoffs. Ordinary Chat owns the
immutable submitted input and retry context as before.

New tabs receive a separate Browser Session through an authenticated, CSRF-
protected one-use launch-token endpoint. A regular instance link still requires
an authorized Browser Session; session credentials never enter App frames.
The App resource URL is not a full-page workspace route. My apps presents a
compact installed-copy library with search and browser-local pin/recent IDs.
Discovery and downloads remain on CoveWeb.

This iteration does not introduce model-initiated actions, a background executor,
automatic App-context retrieval, or executable views inside historical answers.
Optional author documentation is not automatically injected into model context.

## Extension: reviewed context and saved answer views

The composer mention now opens a context review. Optional manifest `assistant`
metadata identifies packaged author reference documentation, fields and a manual
context action. The user loads and selects records before attaching them to the
opening composer. The Local Service validates metadata, grants and selection
bounds; ordinary source preparation freezes the reference for every target and
retry. Guides are untrusted source text, never system instructions. Local view
routing IDs stay out of provider input. No new background executor or model tool
calling is introduced.

Optional `views.inline` entries can render that snapshot inside the associated
answer after explicit user activation. This supersedes the earlier exclusion of
historical executable views: only the installed matching release may render;
all SQL, AI, action and Chat-write RPCs are rejected in inline surfaces. Updated,
disabled or deleted copies retain the plain saved selection. Opening the live
App uses the original composer's destination and existing permissions. Page and
panel entries can optionally differ; ordinary single-entry Apps remain valid.

Composer destinations are owned by the workspace rather than a mounted input.
Hiding the side-conversation input cannot invalidate its handoff. App URL intents
are consumed by the workspace, including from Projects, with existing guarded
navigation when leaving a Debate.


Opening a side panel is separate from attaching App data to a draft. The composer
shows only actual prepared App context, as a compact preview/removal card with
the App name and selected record count. It does not mirror an open panel as a
persistent @ tag. Removing the card removes its source input and snapshot from
the unsent message, while the panel can remain open. Ordinary file/web sources
keep their existing presentation and the shared source budget remains enforced.

SDK 1.8 adds an optional local raster thumbnail to a selected record. Review and
saved views display it beside the text, including when the original release is
unavailable. The inline surface can use the selected thumbnail. Source text for
models omits its bytes. Hosts that expose `cove.actions.thumbnailLimits` account
for local image URLs separately from the selection and reference text.

Records can include a pair of labeled raster previews of the work. The App renders
them at capture time. Chat displays the selected image and lets the reader compare
the pair from the frozen record, including after the App is updated or removed.

The host uses the same saved-preview controls for all Apps. Historical records
without named previews use the standard record layout and can open an installed
matching inline view. Manifest names do not select a branded host renderer.
