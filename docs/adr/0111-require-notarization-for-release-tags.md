# Require notarization for release tags

This supersedes [ADR 0016](0016-make-release-notarization-configurable.md)
for release tags. The release workflow must verify Developer ID signatures,
stapled tickets and Gatekeeper assessments on the app and disk image before
creating a draft. A successful ad-hoc build can still fail first launch.
Missing credentials or failed assessments therefore block tag distribution.

Manual test builds can still use ad-hoc signing. They keep the Keychain
default and cannot create a release draft.
