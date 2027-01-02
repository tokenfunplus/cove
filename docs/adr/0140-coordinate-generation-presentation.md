# Coordinate Generation presentation by operation and attempt

## Context

A retry reuses a Batch ID while replacing one Generation. Several windows may
observe the same Batch. A late event, stop confirmation or history response
can arrive after the user has moved to a new turn. Browser verification may
also outlive the stream that produced the answer.

## Decision

Each Chat or Answer Tools runtime owns one presentation controller. A send,
retry or restore acquires an operation synchronously before its first await.
During admission the controller holds the conversation and the pending
command. A branch edit transfers this ownership before switching views.
The running phase binds it to the accepted Batch and its Generation IDs.
Only the current owner can publish progress, apply a snapshot or release
the controller.

Stopping waits for pending admission and coalesces repeated clicks.
A retry still being admitted is stopped by its returned Generation ID.
Navigation and clearing wait for confirmation. Cancelling a browser
observer ends its subscription independently of the Chat stop command.

Ordinary work streams from Chat. Only the submitting runtime starts a
browser transport for a pending private target. Mixed comparisons await
both the event stream and browser settlements, including delayed verification.
Restoring a conversation or reconnecting only observes existing work.
The observer resumes from the last event ID, checks the saved attempt IDs
and bounds consecutive failures to read status. A focus or online event
can resume observation after an interruption. Restore the live text and
its Batch event cursor together. When another window retries a target,
discard the previous attempt's stream and observe the replacement from
the start. A delayed save keeps the answer visible while Chat retries
persistence.

An acknowledged settlement can update presentation before the history read
succeeds. If history is temporarily unavailable, keep the live answer and
retry the read. The refreshing phase permits a new command to supersede the
read. Recovery never issues a new inference or retry command.

## Compatibility

This extends [ADR 0019](0019-separate-frontend-presentation-and-api-hooks.md).
Chat retains its lifetime and concurrency rules under
[ADR 0022](0022-bound-browser-generation-lifetimes.md) and
[ADR 0126](0126-scope-model-execution-to-shared-resources.md).
The stored conversation remains authoritative under
[ADR 0011](0011-separate-generation-command-and-event-stream.md).
No persisted browser state or new endpoint is required.
