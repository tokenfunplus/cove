# Pin browser App update signers

Date: 2026-11-30

This extends ADR 0074 without changing its trusted-code execution model.
Browser App packages may carry a detached `signature.json`. An Ed25519 signature
covers a domain-separated digest of every other package file, including the
manifest. Invalid signatures fail import. The installer retains the verified
public key with the immutable release and requires that same key for updates of
a signed copy. Unsigned replacements and different keys cannot update that copy;
they may be installed separately after review. Recovery restores the original
release and its key together with its database.

The first key is trusted by the user at installation. A valid signature proves
key possession and content integrity, not a person's identity, official status,
or freedom from malicious behavior. Publisher strings remain unverified labels.
Unsigned personal packages remain supported with an explicit source warning.
Key rotation and public-market trust roots are outside this change. Keep keys
outside source folders; the CLI creates private key files with mode 0600 and
never includes the key in a package.

Signing rejects source resources with the same filesystem identity as the private
key, including hard links and case aliases. Existing release uniqueness by
publisher label, App identifier and version still applies to separate copies.
A different signed package must use an unused version; import diagnostics and
the author guide explain that constraint.

App documents and containers deny optional browser device, capture and clipboard
permissions and disable DNS prefetch. These are defense in depth, not a complete
network firewall. WebRTC remains a documented residual risk. The trusted host
bounds App RPC request rate in addition to concurrent requests. This protects
ordinary host dispatch, not browser scheduling against arbitrary JavaScript.
SQL remains a conservative trusted-code guardrail, not an authorizer sandbox.

A stronger hostile-code boundary requires a separate controlled execution
architecture. No zero-egress, process-isolation or malicious-code safety claim
is introduced by these measures.
