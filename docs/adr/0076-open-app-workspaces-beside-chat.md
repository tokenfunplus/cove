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
