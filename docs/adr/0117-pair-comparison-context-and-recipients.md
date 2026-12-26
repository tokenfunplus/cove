# Show context choices beside comparison recipients

This extends [ADR 0091](0091-guide-chat-setup-and-show-delivery.md) and
[ADR 0093](0093-center-chat-controls-on-the-composer.md). It keeps the
[Selected Answer rule](0015-use-a-selected-answer-for-comparison-context.md).

The main composer keeps attachments, Tools, Web search, model selection
and Send in the toolbar. Read webpage and Tasks live in Tools. Context
review sits beside the delivery destination on wide screens and in Tools
on narrow screens and in Focus. The summary counts current attachments
by kind. It treats copied text as ordinary draft text. The existing
Local Service preview supplies the actual included history and sources.

After a comparison, **Use as context** or **Skip this turn** controls what
the next prompt includes. Narrow layouts keep the action for the viewed
reply beside the composer. **Send to** in main Chat offers explicit
shortcuts to each comparison target and the complete ordered set. These
use the current Provider and model IDs and the existing settings write.
They leave the saved answer selection untouched. Sending waits for that
write to settle. If selection fails, the previous recipients remain in
place. Focus and Quick Panel keep their compact destination controls.

Column focus and proportional scroll synchronization are local reading
choices. Blind comparison keeps names and passage tools hidden until
reveal. The comparison summary uses the same verification outcomes as
each byline, separating missing evidence, pending checks, failures,
gateway verification and model verification.

Differences, Best of both and Challenge are visible after two eligible
answers. Comparing checked passages under Best of both runs on the Mac.
Draft differences in that view copies only the selected passages into
the prompt for review. Full-reply Differences retains its existing
behavior. Neither operation selects context or starts a Generation.
