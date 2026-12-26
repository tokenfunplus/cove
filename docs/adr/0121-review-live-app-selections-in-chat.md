# Review live App selections in Chat

This extends [ADR 0076](0076-open-app-workspaces-beside-chat.md). An explicitly
opened, visible panel can run beneath a completed single-model answer. Saved
inline views retain their read-only contract. Opening a live panel shares the
displayed user message with one installed copy for that session. Historical
answers never restore permission or execute App code automatically.

With chat.attach and the user's sharing choice, the first panel document can
publish a one-line selection with chat.updateReply. It occupies one removable
draft source. Revisions replace that source and invalidate pending previews.
A follow-up freezes the current selection and retains the original model
response separately. An exact-name question can display the attributed saved
choice when the model changes the names. Provider output stays available.

The composer labels direct meal edits and offers ordinary Chat as an alternative.
Send invokes the registered meals.edit action on the visible copy. The App owns
drafts, inventory, preparation and cooking state. A model can suggest a bounded
command through the existing App model approval flow. Only an explicit Apply
invokes that suggestion. Unrecognized responses leave the draft untouched.

A meal edit is tied to the exact draft selection and installed copy reviewed
by the user. Chat requests include the copy's revision. The service rechecks
the revision and chat.attach before issuing the action. A newer selection,
a removed attachment or a closed panel cancels an edit awaiting dispatch.

Dispatch consumes the reviewed snapshot. An action receipt confirms only the
action result. Chat blocks reuse of the old snapshot until a fresh publication
is captured or the user removes the attachment.
