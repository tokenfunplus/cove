# Review Ask Cove handoffs before sharing

This extends [Browser conversations](0092-identify-browser-conversations-in-history.md)
and [local tasks and memories](0112-review-local-tasks-and-share-memory.md).
It supersedes the Project metadata limit in
[ADR 0088](0088-save-browser-highlights-in-reading-inbox.md).

## Decision

- A paired extension can submit the reviewed text alone to create one
  personal memory through Chat. The operation returns no memory data and
  grants no edit, read or delete access. It shares the Studio and Tasks
  limits. A second operation stages text for a Local tasks draft in the
  original Browser conversation. It accepts no steps or action parameters.
  An archived or missing destination prevents staging. A newer thread
  cannot take its place.
- Continue in Cove resolves a turn checked against its pairing and thread.
  Chrome cannot supply an arbitrary conversation destination. Both open
  operations return a random single-use ID for a `cove://handoff/` link.
  The service retains up to eight pending references per pairing in memory
  for at most two minutes. Revocation clears them. The link contains no
  selected text, chat content or credentials.
- The Launcher supplies its usual independent launch authorization.
  The Local Service consumes the ID, navigates to an existing conversation
  and binds any staged draft to the new Browser Session. The Chat Surface
  retrieves it once through a CSRF-protected POST. No handoff submits a
  turn or runs a task. Leaving the destination invalidates a pending review.
  A new request is required after expiry or a restart of the Local Service.
- The Project picker also receives `local_only`. It previews the Markdown
  and submits the displayed policy with the revision. Chat checks policy
  under the same lock as policy changes and the store checks revision.
  Earlier clients can omit the new field. New clients require a known
  policy. Existing sources, context limits and execution rules from
  [ADR 0116](0116-enforce-project-chat-policy-at-admission.md) still apply.
- For enabled copies that accept browser selections, the catalog includes
  up to four validated `views.suggestFor` examples if present. In the
  manually opened Chrome selection chooser, the extension may rank
  compatible copies locally by selected text and App metadata. This is a
  display preference. It neither suggests a task in Chat nor starts a model,
  opens a copy or forwards the text. The user chooses the recipient.

The existing extension grant covers these reviewed operations. Site
permissions remain Chrome settings independent of pairing. Removing a site
stops persistent features across the ports covered by the same host grant.
Saved Reading Inbox entries are unchanged.
