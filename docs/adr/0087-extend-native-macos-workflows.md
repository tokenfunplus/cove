# Extend native macOS workflows

Date: 2026-12-12

This extends [Quick Panel](0059-add-the-macos-quick-panel.md), [selected text imports](0061-import-macos-content-into-quick-panel-drafts.md), [screen capture](0078-import-screen-regions-into-quick-panel.md), and [App workspaces](0076-open-app-workspaces-beside-chat.md).

The Launcher reads active model download status through its authenticated control channel. Stop and Open On This Mac use the existing Local Service download and workspace paths. The optional capture shortcut invokes the same system region picker as the menu action. The voice note recorder starts after a user action and microphone authorization. It stops before passing bounded audio to the existing local processing pipeline. The transcript enters the editable Quick Panel through normal desktop import review.

Finder Services reads one selected regular file with a supported suffix and a 4 MiB bound. The system Photos picker supplies one selected image. Cove prepares a bounded PNG with orientation applied and presents Chat, text extraction, and background removal choices. The trusted Quick Panel receives filenames and bytes through the existing argument-bound bridge. The existing attachment preview owns validation and draft admission. The user reviews the draft and chooses when and where to send it.

Terminal draft input accepts up to 60,000 UTF-8 bytes from standard input. The bundled command opens a private, expiring handoff file with Cove. The Launcher removes the file after Quick Panel accepts the draft for review. The command waits briefly for that acknowledgement and prints a retry command if the handoff remains pending. Opening a Mini App package creates the ordinary package preview and binds it to a one-time authenticated handoff. Installation and upgrades use the existing review and permission checks. Finder Quick Look displays bounded static package metadata and declared permissions.

An independent macOS Mini App window hosts the same installed copy under its own authenticated web surface. The Launcher keeps one window per copy and remembers its frame. The host validates the copy and its grants through the existing App runtime.

The file picker also accepts a request from the installed entry that matches the container mounted by the trusted page. This gives the sandbox no window bridge access. The window advertises `nativeFileDialogs` in the App context. For reviewed exports in this window, the Launcher reports success after moving the staged download to the chosen destination. Cancelling the system sheet returns `downloaded: false`. Paths stay in the Launcher. Ordinary browser exports retain the download initiation semantics of [ADR 0079](0079-add-user-mediated-app-host-tools.md).

The host review and native sheet share one ten-minute deadline. The Launcher checks it before moving the staged file into place. After handoff, the host allows up to ten additional seconds for the reply. If no reply arrives, the host tells the user to check the destination before retrying. The SDK allows 630 seconds for native saves, including text saves sent before the first host context arrives. Teardown and expiry cancel the individual download by its unique blob URL. A late callback cannot commit a cancelled file or settle a later request.

The Quick Panel can analyze a selected screenshot attachment on this Mac. Vision text recognition outlines a single matching label in the screenshot preview and reports ambiguity for multiple matches. On macOS 26 or later, Vision recognizes one table and displays editable cells. The native save dialog writes the reviewed CSV. The caption and table tools operate on a captured image and the user acts in the original application.
