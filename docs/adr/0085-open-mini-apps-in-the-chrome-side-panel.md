# Open Mini Apps in the Chrome side panel

Date: 2026-12-08

This extends [App workspaces](0076-open-app-workspaces-beside-chat.md) with a
Chrome side panel surface. A paired Ask Cove extension lists enabled installed
copies and opens one in a Cove-owned container. It selects the package's panel
entry when one is declared. Each copy continues to use the same package,
instance database, and on-device model permissions as its Cove workspace.

Opening a copy issues a short-lived view credential scoped to the pairing,
instance, generation, and settings revision. The extension keeps both
credentials in its own context. An App document runs in the existing
opaque-origin sandbox and talks through the release-scoped container. Separate
container routes pin the parent for each supported Ask Cove origin, one for the
Chrome Web Store and one for the unpacked extension. Chrome App assets permit
both pinned origins as ancestors. Ordinary Cove frames retain their original
ancestor lists. SQL calls
use the existing App runtime and lifecycle fences.

The Chrome surface provides App SQL, confirmation and notices, and text
generation with a permitted managed Cove model. The Local Service resolves the
copy's configured model or role and enforces on-device-only admission. Model
task reads and cancellation are scoped to the view and use the request UUID.
Closing a view revokes its access and cancels its in-flight model task.
Completed results remain in Cove's task history. The **Open in Cove** link
uses the existing Launcher handoff to open the same installed copy for its
full tools. An App's saved workspace survives closing a side panel or
revoking the Chrome pairing.

An installed copy can declare a supported input with an object in its manifest's
`accepts` array. The paired list reports host input types even when empty, and
opening a copy reports the current release and its declarations. For
`cove.browser-selection/1`, Ask Cove retains a window-local snapshot for 15
minutes. It offers the reviewed text and domain to the explicitly chosen view,
including the sanitized page link only on request. That document acknowledges
the delivery UUID after saving. Retrying the same delivery reuses the UUID.
Ordinary App launches receive the usual context.

## Foreground browser tables and row handles

A second input, `cove.browser-table/1`, extends the same reviewed delivery
mechanism. The extension owns matching, preflight confirmation and the final
row review. A live session uses the scoped view and a separate eligibility
check so Apps without a database can request a pick. No tab contents travel
through that check. Session handles are random, document-scoped and discarded
on invalidation. A fixed passive overlay can show ranks or reveal a reviewed
row. Desktop, phone and saved inline views do not advertise browser operations.
The [author guide](../browser-app-authoring.md) describes the interface.

For releases compatible with older strict manifest parsers, a packaged
`cove-optional-inputs.json` resource can explicitly opt into receiving tables.
The extension catalog, view opening and session check resolve the same supported
inputs from the immutable release. A missing or malformed optional resource adds
nothing. A text receiver alone cannot start a session.

Beta 26 strictly decodes every installed manifest when listing copies. The
registry therefore omits direct table declarations, which newer hosts recover
from the immutable package manifest. Package bytes, signatures and website
consent stay unchanged. An unreadable manifest excludes only its own copies
from inventory and update discovery. Admission still rejects those copies.

An explicitly approved same-origin page turn can keep the panel session open.
The extension chooses and revalidates a unique numbered next link. It retires
the original document handles, checks the destination and requires a fresh
row review. Other navigation ends the session. On explicit request, the
extension remembers field positions and types locally for a copy and origin.
This grants no ongoing site access. Mini Apps never choose a URL or receive
the stored layout.

Reviewing additional loaded rows on the same page also retires prior handles.
Mini Apps can outline an approved row without scrolling. A separate opt-in
in extension UI shares only the active reviewed row handle while linked,
never page events, coordinates, text or the user's browsing history.

## Reviewed links after a session

A user can opt into including the displayed, sanitized page link with reviewed
rows. A separate source reference binds that URL, capture time and reviewed
text to the installed copy using a profile-local signing key. It carries no DOM
path or session handle. After another confirmation, the extension can revisit
that exact source and try to locate the text. No access grant, tab state,
match result or page content is returned to the App.

The extension can bind opaque, copy-specific identifiers for a page with
its filters and a linked item to the same proof. Raw filter values and
unreviewed link addresses stay out of the delivery. Revisiting a saved
source uses the reviewed URL without text fragments. Only a verified page,
unique match and matching item identity can trigger scrolling. A new tab
may require an explicit toolbar gesture for access. Older references without
a page identity open the page only.
