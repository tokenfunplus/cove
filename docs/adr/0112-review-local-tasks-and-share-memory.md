# Review local tasks and share saved memories

This extends [ADR 0106](0106-review-chat-suggestions-before-sharing.md) and
supersedes the limits on background matching and suggesting draft preferences
in [ADR 0105](0105-save-canvas-versions-and-explicit-memories.md) and ADR 0106.

## Decision

- Require explicit installation of Cove Intent before offering automatic
  tool, memory or Mini App task suggestions. This replaces the earlier
  default of matching drafts on every installation. Removing the model
  disables matching and retains saved corrections. Manual Tasks and memory
  management remain available. After installation and a
  pause in full Chat, match complete drafts of up to 512 characters. Return
  only a count for memory matches. The inline path starts no model worker.
  Suggesting new memories from a draft is a separate browser preference,
  off by default. Neither path saves or attaches a memory.
- Keep skill recipes local to their scope, with at most eight known steps.
  A trigger only proposes a task. Foreground task transforms use zero
  temperature to reduce variation in numbers and times. This leaves regular
  Chat sampling settings unchanged. Review output and App fields before
  handoff. An App receives an explicit action through its installed manifest.
  Recall copies reviewed excerpts into editable text. A prepared memory
  attachment instead checks the session, scope and revision until use.
- Studio and Tasks share the same personal and project memory rows.
  Pausing hides an entry from Tasks. A conversation owns its chat-only
  memories. Clearing chat history removes those entries and training
  examples. Independent library items and saved skills survive. Removing
  a project deletes its scoped entries.

## Compatibility

Schema 38 distinguishes private task previews from mainline schemas 34 and
35 by table shape. Import shared memories into the library and keep private
entries with the owning conversation. Preserve revisions, corrections,
skills and existing library history in the same transaction. A failed
migration rolls back. Returning to an older host requires restoring a
complete pre-upgrade backup with every service stopped.
