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
