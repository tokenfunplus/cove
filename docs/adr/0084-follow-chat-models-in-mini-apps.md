# 0084. Preselect Mini App permissions and follow Chat model selection

Accepted.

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
speech models and voices. The App receives the role IDs. Cove owns the bindings,
applies the corresponding grant, resolves the role again at admission, and keeps
the existing prompt and speech reviews. Each role can inherit the copy's default
language target and the user's speech preferences. The no-role speech call retains
the Japanese compatibility behavior in [ADR 0079](0079-add-user-mediated-app-host-tools.md).

## On-device-only text requests

A browser App can request `ai.generateLocal` with the existing text-generation
grant. It follows the same copy override or active Chat selection. The trusted
host and the application service both reject external targets, even when the
copy also has cloud permission. The request never opens external prompt review.

## Pet behavior

SDK 1.14 adds `ai.selectPetAction` to installed Apps with the existing
text-generation grant. It runs the pinned PetInst 270M v2.2 Q8_0 model using
the managed llama.cpp worker and the shared App task admission, cancellation,
and settlement lifecycle. It has its own fixed model, ignores Chat and App
model selections, and needs no cloud permission or provider account.

Hugging Face gates the artifact. Users accept the model terms on Hugging Face
and import the GGUF through Settings > On this Mac. Cove streams the file
through the existing verified model installer with the published byte length and
SHA-256. PetInst never appears as a Chat target. The prompt and eight
argument-free behavior choices are bounded. The result is a validated action
name. The App owns animation, timing, and behavior state.
