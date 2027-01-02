# Bind application services and verify wire contracts

This narrows [ADR 0012](0012-make-chat-the-local-service-application-facade.md)
to Conversation and Generation behavior. Routes previously discovered
optional methods on Chat during requests. A changed method signature could
leave a production route unavailable while the application still compiled.

## Decision

The Local Service assembles Studio search, Library, Chat and shared Workspace
settings. Studio coordinates candidate lookup, ranking and the final
visibility check from [ADR 0134](0134-index-studio-search.md). Library owns
saved material, recordings, visuals, related memories and usage queries.
Chat coordinates memory invalidation with generation admission and history
clearing. Persistence owns SQL, migrations and local files.

The HTTP adapter accepts explicit interfaces per route group. The default
bindings must compile against the host. A partial host can supply a subset
without implementing unrelated operations. Chat remains responsible for
generation lifetimes, including the work that uses shared model resources.

## Compatibility

Existing paths and payload identities stay stable. The settings revision
requirement is described in [ADR 0141](0141-compare-workspace-settings-on-write.md).
Checked-in JSON schemas define the structural types of the covered service
responses. A deterministic generator emits the TypeScript definitions.
Commands, browser drafts and projections without schemas remain explicit
types. The Mini App package manifest is a separate file format.

TypeScript cannot express every conditional constraint, size bound or
format. Service tests resolve schema references from the repository and
validate fixtures, HTTP output and streamed events. The normal CI checks
reject stale generated types and incompatible response shapes.
