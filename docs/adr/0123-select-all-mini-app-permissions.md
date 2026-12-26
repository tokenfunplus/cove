# Select all available Mini App permissions during review

## Decision

**Allow All** in phone pairing selects every listed copy and all permissions
available for it, including editing and deletion under editing. It includes
eligible camera, local model, voice and Local HTTPS transfer permissions.
Selecting one copy individually still starts with read access. Disabling
editing clears deletion. Clearing a copy clears its permissions.

The Launcher sends explicit per-copy lists for the current invitation after
**Allow Once**. The Chat picker, single-copy shortcut, eligibility checks
and reviews for photos and transfers stay independent. This supersedes the
bulk selection rules in [ADR 0095](0095-scope-phone-access-to-one-channel.md),
[ADR 0098](0098-approve-phone-input-tools.md),
[ADR 0100](0100-review-shortcut-transfers-on-a-paired-phone.md) and
[ADR 0111](0111-review-one-photo-on-a-paired-phone.md).

In the browser installation and update dialog, **Allow all** selects only
the package's declared capabilities and the external AI option when text
generation is offered. Turning off text generation clears external AI
both during review and in App settings. Re-enabling text generation
requires an explicit choice to enable external AI again.
Sending an external prompt still requires review each time.

This records the current installation defaults in place of the preselection
rules in [ADR 0084](0084-follow-chat-models-in-mini-apps.md). New optional
permissions start off. An update retains the chosen copy's existing grants
that are still declared. Switching copies reloads that copy's choices.
For a same-version target, the service verifies the package and returns the
existing copy unchanged. The dialog directs users to App settings for
permission changes and offers **Allow all** again for a new copy.

Both controls show partial selections and allow individual changes before
approval. Clearing a fully checked control clears all its options.
