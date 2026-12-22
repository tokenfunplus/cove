# Center Chat controls on the composer

This supersedes the decorative motion exception in [ADR-0020](0020-use-tailwind-recipes-and-shadcn-primitives.md).
Continuum uses two bundled still illustrations for light and dark appearance.
Short windows can omit the illustration to keep the draft accessible.

The main Chat workspace presents a single model picker beside Send. The
header retains comparison setup and privacy status. A model count reopens
comparison setup when several recipients are active. The picker remains
available to repair an unavailable target. Focus and Quick Panel retain
compact controls. The destination summary continues to identify recipients
before submission as required by [ADR-0091](0091-guide-chat-setup-and-show-delivery.md).

On narrow surfaces, changing the visible comparison reply is local reading
state. Only an explicit context choice or skip changes the next turn.
Opening a saved reply's header shows the recorded Provider and verification
details. These presentation changes leave the Local Service API, saved
conversations and generation lifecycle unchanged.
