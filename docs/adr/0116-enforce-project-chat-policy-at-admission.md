# Enforce project chat policy at admission

Extend [Project snapshots](0045-add-projects-and-independent-context-snapshots.md)
and [local chat](0053-integrate-local-capabilities-into-chat-and-projects.md).
The existing saved project restriction and the window preference both apply.
The more restrictive choice wins. Opening a project leaves the window choice
and the saved Web search preference intact.

Chat reads current membership before Provider discovery and checks again
under the admission lock after discovery. Policy writes and membership
changes use the same lock. Edited prompts and retries also check the
original snapshot's project. Restricted requests require a managed local
chat model and reject Web search. Accepted batches save the effective
restriction for subsequent retries. Replaying an accepted command retains
its original response. Already running work continues.

Project reads expose `local_only`. The project home and chat bar share the
existing `PUT /api/privacy/projects/{project}` command. A policy change
invalidates project reads in open windows. Chat enforces the restriction
even if a change notification was missed. The composer blocks remote
destinations while loading project details and while updating policy.

Moving to an unrestricted destination or dissolving a restricted project
now requires `confirm_local_exit: true` after reviewing how future turns
may use selected history. A missing confirmation returns HTTP 409 with
`project_local_exit`. The original policy remains available for historical
snapshots. The project editor still supports explicit webpage imports.
Separate Debate sessions, exports, manually copied text and model downloads
retain their existing rules.

Storage keeps the existing `privacy-policy.json` and SQLite schema 38.
Restore both together. Earlier clients must reload the updated Chat Surface
to confirm a move out of a restricted project.
