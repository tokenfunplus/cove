# Prepare installed Mini Apps for first use on a phone

Date: 2026-12-16

This extends [the phone channel](0095-scope-phone-access-to-one-channel.md).
An installed package may include a root cove-startup.json with format
`cove.startup/1` and the same steps used by its SDK migration. At installation
the Mac runs these steps in an empty database under the existing migration
limits and lifecycle lock. A nonempty database must already have exactly the
same migration history. A changed history on update keeps the existing
desktop startup and recovery requirement. The phone still only verifies
history. Packages without this file retain their original startup behavior.

For [paired Shortcut transfers](0100-review-shortcut-transfers-on-a-paired-phone.md),
a local distribution may pin the SHA-256 of its signed Morsel Steps file at
build time. Only the trusted phone host for a transfer-approved view can
request that fixed file, via the paired channel. No filename, URL, credential
or measurement is provided by the Mini App. Generic builds have no pin.
Installation and Health authorization remain explicit iPhone actions.
