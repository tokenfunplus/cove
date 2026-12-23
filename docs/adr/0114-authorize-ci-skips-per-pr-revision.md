# Authorize CI skips per PR revision

This supersedes the requirement in [ADR 0028](0028-require-pr-checks-and-sign-published-downloads.md) to execute every check on every PR revision. The four required check names, branch protections, review requirements and release signing stay in place.

## Decision

Adding `skip-ci` to an open PR requests a skip for its current head. Both [CI](../../.github/workflows/ci.yml) and [CodeQL](../../.github/workflows/codeql.yml) call the same [read-only workflow](../../.github/workflows/pr-ci-skip.yml). It checks the human label actor's current repository role (`maintain` or `admin`), the live head SHA and the label. It records an authorized actor and SHA in the run summary. An unavailable API, missing permission or stale event defaults to running the jobs.

The request applies only to the initial label event. A push, reopen, rerun or any other label change runs checks normally. Label changes can replace an in-progress run because the workflows use per-PR concurrency. The label may remain visible after a push. Check the latest runs for the actual outcome. Pushes to `main`, scheduled scans and release workflows do not use this exception.

GitHub accepts [skipped jobs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-jobs-with-conditions) for required checks. [Skipping an entire workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs) can leave checks pending. CodeQL uses two explicitly named jobs with shared steps because GitHub evaluates job conditions before expanding a matrix.
