# 0084. Preselect Mini App permissions and follow Chat model selection

Accepted. [ADR 0123](0123-select-all-mini-app-permissions.md) supersedes the installation defaults below.

This revises the installation defaults in [ADR 0073](0073-host-declarative-mini-apps-on-the-mac.md)
and the model workflow in [ADR 0074](0074-run-app-owned-mini-app-interfaces.md).
New copy reviews preselect declared capabilities, including optional ones, and the
available cloud-model permission. Users can clear them individually before installation.
Updates retain prior choices for existing capabilities and preselect newly declared ones.
Existing copies keep their stored permissions. Restore and recovery retain their access resets.

An installed browser App with no model override uses the first active Chat target for each
text request. The host binds the reviewed provider and model to admission. External prompts
still require the copy's cloud permission and a per-request destination review.
Declarative App model pickers start with the Chat target when compatible with their task
policy. Local image recognition prefers the selected local vision model when available.
Image generation uses installed text-to-image models.

## Named roles

A browser App copy can bind named roles to different language targets and managed
speech models and voices. The App receives role IDs. Live App context can
also carry the configured speech model and voice labels and their supported
languages. Managed playback reports the labels that actually produced the
audio. Cove owns the bindings,
applies the corresponding grant, resolves the role again at admission, and keeps
the existing prompt and speech reviews. Each role can inherit the copy's default
language target and the user's speech preferences. The no-role speech call retains
the Japanese compatibility behavior in [ADR 0079](0079-add-user-mediated-app-host-tools.md).

## On-device-only text requests

A browser App can request `ai.generateLocal` with the existing text-generation
grant. It follows the same copy override or active Chat selection. The trusted
host and the application service both reject external targets, even when the
copy also has cloud permission. The request never opens external prompt review.
