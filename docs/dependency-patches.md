# Local dependency security patches

GitHub withdrew [GHSA-fc5q-39xc-vjpf / CVE-2026-112366](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) on November 18, 2026. Cove retains its existing parser limits for build and test filters. Vite 7.3.8, Vitest 5.1.2, tinyglobby 0.2.17, and fdir 6.5.0 resolve to picomatch 4.0.7. Rollup 4.63.1 also embeds six parser copies across four distribution files. Updating only the standalone package leaves those bundled copies unchanged.

## Patch behavior and compatibility

`pnpm-workspace.yaml` and the frozen lockfile apply [the picomatch patch](../patches/picomatch@4.0.7.patch) and [the Rollup patch](../patches/rollup@4.63.1.patch). These are Cove-local conservative changes, not an upstream fixed version. Repeated extglobs can otherwise compile to ambiguous nested regular-expression repetitions and consume excessive CPU on a nonmatching input.

The parser retains its existing safe flattening of character repetitions. Other repeated extglobs may repeat only prefix-free ASCII literal alternatives. Wildcards, regex syntax, quoted/non-ASCII branches, and escaped branches use the parser's existing literal fallback. Case-insensitive comparisons fold ASCII case; rejecting escapes also covers `unescape` and Windows separator aliases. Setting `maxExtglobRecursion: false` relaxes the depth limit without disabling this ambiguity guard.

This intentionally restricts complex repeated-extglob syntax in build/test filters. Ordinary project globs, braces, dotfiles, escaped filenames outside repeated extglobs, negated extglobs, simple alternatives such as `+(foo|bar)`, and Vite include/exclude filtering retain their tested behavior. No application chat input is intentionally routed into these build-time glob filters.

## Audit gate

Run `pnpm run audit:dependencies` for the CI gate, and `pnpm audit` to inspect the registry's raw report. The registry cannot inspect local patches. The December 18, 2026 refresh verified one reachable copy each of picomatch and Rollup, all five patched file checksums and all six embedded analyzers. The registry no longer listed the withdrawn advisory, so the audit passed without using the historical exception.

The gate first checks the exact lockfile inventory and every reachable installed picomatch/Rollup package version and patched source checksum. It follows pnpm consumer dependency edges, including aliases and peers, rather than unused cache directories. Missing, additional unpatched, renamed, modified, or differently versioned parser copies fail closed. The lockfile checksum forces dependency changes to receive a new bundled-copy review.

Only after verification may the gate recognize this exact advisory revision as locally patched. Its identifier, CVE, affected version/range, absence of an upstream fix, and update timestamp must match. Changed advisory records require renewed review. Registry failures, malformed/incomplete reports, muted findings, and all other moderate-or-higher advisories remain blocking. The existing low-severity SDK elliptic advisory remains visible. No advisory-wide pnpm ignore rule or `--ignore-unfixable` option is used.

## Verification and maintenance

`node --test scripts/dependency-security.test.mjs` exercises the public matcher and direct compiled-regex sink in bounded child processes, including single-branch attacks, alternate encodings, flags, `unescape`, and Windows separators. It checks all six Rollup analyzers, legitimate filters, checksum/inventory tampering, and audit failure handling. These checks also run under `make test-scripts`. Production web builds and browser acceptance exercise the patched bundler in Cove's normal workflow.

When changing the dependency graph, inspect all standalone and bundled parser copies, regenerate the pnpm patches and lockfile, update the reviewed checksums in `scripts/audit-dependencies.mjs`, and rerun the regression suite, `make check`, the web tests/build, browser acceptance, and the audit gate. Do not merely copy a new checksum to make CI green. Review upstream releases and the advisory again; remove both local patches and the exact-advisory recognition once a verified upstream release replaces every affected copy.

The November 21, 2026 addition of `mdast-util-from-markdown@2.0.2` for citation structure adds CommonMark dependencies without changing existing locked versions or introducing another picomatch/Rollup copy. The reachable picomatch 4.0.7 and Rollup 4.63.1 inventory and all reviewed parser byte checksums remain unchanged. The lockfile checksum was renewed after that inventory review; the exact-advisory gate and parser regression tests remain required.

On December 2, 2026, Cove updated the NearAI SDK's transitive `ws` dependency to 8.23.0. The override covers the exact 8.21.0 pin in ethers 6.17.0 and the optional peer in openai 7.39.0. Both now resolve to one fixed copy. Review the override when ethers updates its pin. The lockfile review confirmed one reachable copy each of picomatch 4.0.7 and Rollup 4.63.1 and verified all five patched distribution files. [Upstream ws advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)

Chat virtualization declares `@tanstack/react-virtual@3.14.12` as a direct web dependency. It reuses the existing resolution and `@tanstack/virtual-core@3.17.10`. Only the web importer changed in the lockfile. The inventory review confirmed one reachable copy each of picomatch 4.0.7 and Rollup 4.63.1 with the same five patched file checksums. Both patches and the advisory handling remain unchanged.
