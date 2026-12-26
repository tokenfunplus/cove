# Review live App selections in Chat

This extends [ADR 0076](0076-open-app-workspaces-beside-chat.md). An explicitly
opened, visible panel can run beneath a completed single-model answer. Saved
inline views retain their read-only contract. Opening a live panel shares the
displayed user message with one installed copy for that session. Historical
answers never restore permission or execute App code automatically.

The existing suggestion menu offers the live route only for a matching
installed copy and an intact submitted request. Named launch uses the same
menu. The suggestion preference and local suppression still apply. There is
no second classifier or per-answer inventory lookup. An ordinary text panel
keeps its side-panel behavior. views.chat can opt into view or summary.
View disables live publishing and editing even with a Chat grant. Summary
requires the chat.attach capability and falls back to viewing without a grant.
A compatible chat.edit action with a grant also opts in without the new field.
Earlier strict parsers require a separate package without views.chat.

With chat.attach and the user's sharing choice, the first panel document can
publish a one-line selection with chat.updateReply. It occupies one removable
draft source. Revisions replace that source and invalidate pending previews.
A follow-up freezes the current selection and retains the original model
response separately. An exact-name question can display the attributed saved
choice when the model changes the names. The attributed summary follows the original, visible model response.

Apps opt into live editing with a text panel, the chat.attach grant and a
declared chat.edit action accepting a single text string. Registration and
dispatch run on the visible panel. Only the separate Edit in App button sends
the input to that action. Enter and Send still use normal Chat. The host
neither classifies draft text nor forwards typing to an app. The app owns
interpretation, model requests, domain validation and confirmation.

An edit is tied to the exact draft selection and installed copy reviewed
by the user. Chat requests include the copy's revision. The service rechecks
the revision and chat.attach before issuing the action. A newer selection,
a removed attachment or a closed panel cancels an edit awaiting dispatch.

Dispatch consumes the reviewed snapshot. An action receipt confirms only the
action result. Detach the consumed publication immediately. A failed capture
also drops only its own revision. Normal Chat remains available without a
stale selection. The panel can publish again within the same approval.
A publication may opt out of editing while awaiting review. That choice
never grants permission and is independent of the wording of the summary.

Prefer a compatible structured task or a locally matched App over fallback
panel ranking. Require evidence of an operation for semantic matches and
suppress weak or crowded ties. Explicit named launches and equivalent
installed copies retain the chooser. Ranking runs locally and never sends
a draft to an App or calls a Provider.

The service orders changes to a copy's grants, installation and availability
against the trusted container's handoff. It checks the copy again after input
validation. A successful check reserves that copy until the container posts
the command or rejects it. A two-second limit releases abandoned reservations.
The host measures from before validation and the container drops late commands.
Other copies stay available. Receipt validation checks the enabled generation
and the result schema independently of later settings revisions.

Each reply publication has an ephemeral ID. The SDK checks the receiving
document and consumes the ID once, before calling the edit handler. The handler
receives the reviewed selection separately from the declared action input and
checks any local changes it has not yet published. No ID is saved in history.
