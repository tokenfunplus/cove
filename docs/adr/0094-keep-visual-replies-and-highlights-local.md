# Keep visual replies and highlights local

The main Chat surface can offer an editable starting prompt and a reading
view for a completed single-model response. This updates the shortcut rule
in [ADR-0063](0063-add-json-interactive-chat-cards.md). Explore fills the
ordinary composer. It makes no request, selects no card type, and changes
neither model instructions nor the interactive capability policy.

The browser checks the user request and a bounded subset of ordinary Markdown
for short creative lists and unambiguous schedules. A matching answer can
show illustrated choices or a local agenda. The reader can switch back to
the original text. Bundled artwork has no dependency on generated media or
remote resources. Existing JSON cards, Mini Apps, comparisons, verification
and generation retain their respective rendering and lifecycle rules.

A selected illustration, checked activity or adjusted schedule lives only in
the mounted reader. The user can insert a visible follow-up, including a
selected name or adjusted schedule, into the draft. Sending that draft uses
the normal Chat path. No hidden interaction data enters future turns. The
saved answer, exports, retries and evidence keep their original values.

Appearance preferences and per-conversation highlights belong to browser
storage at the current origin. A highlight stores a message identifier,
kind, offsets and length. The reader resolves it against the current reply.
It never persists a second copy of the prose. Unresolvable references can be
removed. Browser storage may be unavailable, and text layout changes may
prevent a quote from being restored. Timeline bookmarks retain their
separate turn navigation role. No service API or schema change is required.
