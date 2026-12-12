# Save browser highlights in Reading Inbox

Chrome captures only after a user gesture. It keeps pending selections and the
latest turn's citation mapping in session storage. Extensions request temporary
tab access for selection anchors and painting. Automatic restoration while the
Highlights panel is open requires optional site access and an active pairing.

Reading Inbox owns durable browser clippings in its installed copy's database.
Its additive migration keeps previous reading slips and adds a unique clipping
key, a source locator, a color and a capture date. Retrying a save or merging a
backup uses the same clipping key. Closing Chrome or revoking its connection
leaves the saved copy available in Cove.

This extends [ADR 0085](0085-open-mini-apps-in-the-chrome-side-panel.md). The
Chrome companion invokes a declared Reading Inbox action in its visible
release-scoped sandbox. The Local Service validates action input and output
through the existing App contract, scoped to the app view and the paired
extension. The companion reads the selected copy through that action.

Web locators record the quote and nearby text. Ambiguous repeated passages are
left unplaced. Local PDF locators include the document fingerprint and page
number from the existing Chat attachment parser. Video locators retain a
timestamp. The original PDF is used transiently for preview. A Project handoff
uses the existing Project source admission and revision check and exposes only
the project's identifier, name and revision to Chrome. It appends a Markdown
source containing the selected excerpts.

Chat continues to own model admission and generation. Browser highlights enter
the Chrome turn only after the user chooses them and submits the draft. The
existing Chrome on-device model policy applies. Answers can refer to numbered
highlights in that turn's frozen selection.
