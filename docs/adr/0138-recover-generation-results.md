# Retry ordinary Generation saves without repeating inference

## Context

An ordinary Provider can finish while SQLite is busy or cannot write.
Reporting a failed Generation at that point loses a complete answer and
encourages the user to repeat a potentially billable request. The write
that records a failure or stop can itself fail.

## Decision

Chat uses one worker per ordinary Generation for both a single request
and a Batch Target. It consumes the stream once, freezes the outcome,
and closes the stream before saving. A completed outcome includes the
answer, reasoning and measurements. If tool rounds together exceed the
storage limit for a token count, omit that count and retain the answer
and other measurements. Failed and stopped outcomes carry
only a code and a user-facing message. Partial output stays out of
storage. Browser-owned verification retains its separate receipt path.

The worker retries only the idempotent terminal transaction. It checks
the saved state on an ambiguous commit, announces a delay with the
existing `activity` event and `saving` value, and backs off from 50 ms to
two seconds. Delayed saves release the model and desktop selection but
keep their conversation reserved. A late stop cannot change a frozen
outcome. In keeping with [ADR 0006](0006-stop-before-clearing-chat-history.md),
deletion and history clearing return an error while a result still
needs saving. Other affected streams still receive a stop request.
Terminal events follow the durable write and journal cleanup.

After an unsuccessful SQLite write, persistence writes a private file
per Generation in `cove.sqlite.pending` beside the database. The atomic
write syncs the file and directory. It includes no Provider credentials,
request context or draft. The same backup, restore and protected storage
rules apply to the journal and the database. A restored working copy
must replay successfully before installation.

This amends [ADR 0007](0007-make-generation-submission-idempotent.md).
Before ordinary interruption recovery, startup replays journaled outcomes
for pending or streaming ordinary Generations. Existing terminal states
win. Missing rows are never recreated. Recovery removes consumed entries
and incomplete temporary files. Invalid committed journal entries for
live rows stop recovery so the original data can be inspected.

Shutdown closes admission and drains ordinary workers without waiting
through the retry schedule. If both storage paths are unavailable the
worker keeps the result in memory and makes one final attempt on
shutdown. A crash before either write succeeds still follows the earlier
interruption rule. Recovery never restarts inference.

## Admission

Following [ADR 0126](0126-scope-model-execution-to-shared-resources.md),
Chat parses submitted document bytes outside the shared admission locks.
An already accepted request returns before parsing. Concurrent duplicate
commands can parse independently but only one may create the Batch.
After parsing Chat repeats the request, phone lease, model selection and
project policy checks and resolves current session sources before the
transaction. This preserves the immutable inputs of
[ADR 0025](0025-snapshot-local-source-documents-for-file-chat.md) and the
policy check of [ADR 0116](0116-enforce-project-chat-policy-at-admission.md).
