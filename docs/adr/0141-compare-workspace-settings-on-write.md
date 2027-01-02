# Compare shared workspace settings on write

Chat, the Quick Panel and additional windows can all change the same
preferences. A whole settings object from one window could silently replace
a newer model selection, prompt or sampling parameter in another.

## Decision

The Workspace service returns an opaque revision computed from the public,
normalized settings. It represents the values, so restoring identical
preferences also restores the same revision. Provider Keys, legacy selection
columns and window-local drafts do not enter it.

Every PATCH includes the revision of the original read and only the intended
changes. The service compares the revision, applies the patch and reads back
the normalized result inside one SQLite transaction. An omitted property
retains its saved value. A null sampling parameter restores the Provider
default. An empty model array clears the selection and legacy columns.

Chat serializes this operation with final Generation admission under
[ADR 0126](0126-scope-model-execution-to-shared-resources.md). Changing the
Active Model Set while it is in use still fails. Other preferences remain
editable. Admitted Generations retain their immutable configuration.

## Conflict handling and compatibility

A missing or invalid revision returns 400. A stale revision returns 409
with code `settings_changed`. A window from an older build must reload.
Local API clients must GET the settings before editing. No database migration
or persistent browser storage is needed for the revision.

The Chat Surface refreshes settings and the Provider list on focus and
after a conflict. This keeps new model selections usable across windows
without reading Provider Keys to refresh model catalogs. It retries a
rejected patch once when every edited value is unchanged in the latest
snapshot. It never retries a request after an ambiguous transport failure.
If a refresh conflicts with unsaved defaults, the user can keep the edits
or adopt the saved values.
Incomplete model choices stay local. This extends the independent language
and chat defaults in [ADR 0132](0132-select-chat-interface-language.md).
