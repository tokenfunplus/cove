import AppKit
import CoveLauncher
import WebKit

@MainActor
final class MiniAppWindows {
    private var windows: [UUID: MiniAppWindowController] = [:]
    private let launch: (UUID, String) -> URL?
    private let stageReference: (String) throws -> Void

    init(launch: @escaping (UUID, String) -> URL?, stageReference: @escaping (String) throws -> Void) {
        self.launch = launch
        self.stageReference = stageReference
    }

    func open(_ id: UUID, view: String) {
        if let controller = windows[id] {
            controller.present()
            return
        }
        let controller = MiniAppWindowController(
            id: id, viewName: view, launch: launch, stageReference: stageReference,
            closed: { [weak self] in self?.windows.removeValue(forKey: id) }
        )
        guard controller.load() else {
            controller.discard()
            let alert = NSAlert()
            alert.messageText = "Cove could not open this Mini App."
            alert.informativeText = "Reopen Cove and try again."
            NSApp.activate(ignoringOtherApps: true)
            alert.runModal()
            return
        }
        windows[id] = controller
        controller.present()
    }
}

@MainActor
private final class MiniAppWindowController: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply, WKDownloadDelegate {
    private static let bridge = "coveMiniAppWindow"
    private let id: UUID
    private let viewName: String
    private let launch: (UUID, String) -> URL?
    private let stageReference: (String) throws -> Void
    private let closed: () -> Void
    private let window: NSWindow
    private let webView: WKWebView
    private var launchAddress: URL?
    private var origin: URL?
    private var downloads: [ObjectIdentifier: DownloadDestination] = [:]

    init(
        id: UUID,
        viewName: String,
        launch: @escaping (UUID, String) -> URL?,
        stageReference: @escaping (String) throws -> Void,
        closed: @escaping () -> Void
    ) {
        self.id = id
        self.viewName = viewName
        self.launch = launch
        self.stageReference = stageReference
        self.closed = closed
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        webView = WKWebView(frame: .zero, configuration: configuration)
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 780, height: 650),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        super.init()
        webView.configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: Self.bridge)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        window.title = "Cove Mini App"
        window.minSize = NSSize(width: 360, height: 350)
        window.isReleasedWhenClosed = false
        window.contentView = webView
        window.delegate = self
        let frameName = "Cove Mini App " + id.uuidString.lowercased()
        if !window.setFrameUsingName(frameName) ||
            !NSScreen.screens.contains(where: { $0.visibleFrame.intersects(window.frame) }) {
            window.center()
        }
        window.setFrameAutosaveName(frameName)
    }

    func load() -> Bool {
        guard let address = launch(id, viewName), let base = Self.loopbackOrigin(for: address) else { return false }
        launchAddress = address
        origin = base
        webView.load(URLRequest(url: address, cachePolicy: .reloadIgnoringLocalCacheData))
        return true
    }

    func present() {
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
    }

    func windowWillClose(_ notification: Notification) {
        discard()
        closed()
    }

    func discard() {
        stopCamera()
        webView.configuration.userContentController.removeScriptMessageHandler(forName: Self.bridge, contentWorld: .page)
        webView.stopLoading()
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
        for item in downloads.values {
            item.download.cancel(nil)
            try? FileManager.default.removeItem(at: item.directory)
        }
        downloads.removeAll()
    }

    func windowDidResignKey(_ notification: Notification) {
        stopCamera()
    }

    private func stopCamera() {
        if webView.cameraCaptureState != .none {
            webView.setCameraCaptureState(.none, completionHandler: nil)
        }
    }

    // The host owns the shutter. A sandboxed frame can never ask WebKit for a stream.
    func webView(
        _ view: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
        decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void
    ) {
        guard view === webView, isTrusted(frame), window.isKeyWindow, window.isVisible,
              window.attachedSheet == nil, origin.protocol == "http", origin.host == "127.0.0.1",
              origin.port == self.origin?.port, type == .camera || type == .microphone else {
            decisionHandler(.deny)
            return
        }
        decisionHandler(.prompt)
    }

    func userContentController(
        _ controller: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        guard message.name == Self.bridge, message.webView === webView, isTrusted(message.frameInfo),
              let payload = message.body as? [String: Any], let action = payload["action"] as? String else {
            replyHandler(nil, "This request could not be verified.")
            return
        }
        switch action {
        case "title":
            guard let title = payload["title"] as? String, !title.isEmpty, title.utf8.count <= 512 else {
                replyHandler(nil, "The Mini App title is unavailable.")
                return
            }
            window.title = title
            replyHandler(true, nil)
        case "stage-reference":
            guard let text = payload["text"] as? String, !text.isEmpty, text.utf8.count <= 20_000 else {
                replyHandler(nil, "Choose a smaller reference to add to a draft.")
                return
            }
            do {
                try stageReference(text)
                replyHandler(true, nil)
            } catch {
                replyHandler(nil, error.localizedDescription)
            }
        case "reconnect":
            if load() {
                replyHandler(true, nil)
            } else {
                replyHandler(nil, "Open Cove again to restart the Local Service.")
            }
        default:
            replyHandler(nil, "This window does not support that request.")
        }
    }

    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let address = action.request.url else { decisionHandler(.cancel); return }
        if action.shouldPerformDownload {
            decisionHandler(isTrusted(action.sourceFrame) && isLocalBlob(address) ? .download : .cancel)
            return
        }
        if let frame = action.targetFrame {
            // The Local Service's page and frame policies govern the sandboxed Mini App.
            if !frame.isMainFrame { decisionHandler(.allow); return }
            if address == launchAddress {
                launchAddress = nil
                decisionHandler(.allow)
                return
            }
            if isAppPage(address) { decisionHandler(.allow); return }
        }
        if action.navigationType == .linkActivated && isTrusted(action.sourceFrame) {
            if let link = MiniAppLink(address), case let .open(instance, _) = link, instance == id {
                NSWorkspace.shared.open(address)
            } else if address.scheme == "https", address.host != nil, address.user == nil, address.password == nil {
                NSWorkspace.shared.open(address)
            }
        }
        decisionHandler(.cancel)
    }

    func webView(_ view: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard response.isForMainFrame else { decisionHandler(.allow); return }
        if let address = response.response.url, isAppPage(address),
           let status = (response.response as? HTTPURLResponse)?.statusCode, (200..<300).contains(status) {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
            reportLoadFailure()
        }
    }

    func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        reportLoadFailure()
    }

    private func reportLoadFailure() {
        guard window.attachedSheet == nil else { return }
        let alert = NSAlert()
        alert.messageText = "The Mini App could not connect."
        alert.addButton(withTitle: "Reconnect")
        alert.addButton(withTitle: "Close Window")
        alert.beginSheetModal(for: window) { [weak self] response in
            guard let self else { return }
            if response == .alertFirstButtonReturn && load() { return }
            window.close()
        }
    }

    private func isAppPage(_ address: URL) -> Bool {
        guard let origin, Self.loopbackOrigin(for: address) == origin, address.query == "surface=app-window" else { return false }
        return address.path == "/apps/" + id.uuidString.lowercased() + "/" + viewName
    }

    private func isTrusted(_ frame: WKFrameInfo) -> Bool {
        let securityOrigin = frame.securityOrigin
        return frame.isMainFrame && securityOrigin.protocol == "http" && securityOrigin.host == "127.0.0.1"
            && securityOrigin.port == origin?.port && frame.request.url.map(isAppPage) == true
    }

    func webView(
        _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
    ) {
        guard webView === self.webView, isTrusted(frame), window.isKeyWindow, window.attachedSheet == nil else {
            completionHandler(nil)
            return
        }
        let picker = NSOpenPanel()
        picker.canChooseDirectories = false
        picker.allowsMultipleSelection = parameters.allowsMultipleSelection
        picker.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? picker.urls : nil)
        }
    }

    private func isLocalBlob(_ address: URL) -> Bool {
        guard address.scheme == "blob", let embedded = URL(string: String(address.absoluteString.dropFirst(5))) else { return false }
        return Self.loopbackOrigin(for: embedded) == origin
    }

    private static func loopbackOrigin(for address: URL) -> URL? {
        guard address.scheme == "http", address.host == "127.0.0.1", let port = address.port,
              (1...65535).contains(port), address.user == nil, address.password == nil else { return nil }
        return URL(string: "http://127.0.0.1:\(port)")
    }

    private struct DownloadDestination {
        let download: WKDownload
        let directory: URL
        let staged: URL
        let destination: URL
    }

    func webView(_ view: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        guard window.attachedSheet == nil else { completionHandler(nil); return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = URL(fileURLWithPath: suggestedFilename).lastPathComponent
        panel.beginSheetModal(for: window) { [weak self] result in
            guard let self, result == .OK, let destination = panel.url else { completionHandler(nil); return }
            do {
                let directory = try FileManager.default.url(for: .itemReplacementDirectory, in: .userDomainMask,
                                                            appropriateFor: destination.deletingLastPathComponent(), create: true)
                let staged = directory.appendingPathComponent("download")
                downloads[ObjectIdentifier(download)] = DownloadDestination(download: download, directory: directory,
                                                                           staged: staged, destination: destination)
                completionHandler(staged)
            } catch {
                completionHandler(nil)
                NSApp.presentError(error)
            }
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let item = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        defer { try? FileManager.default.removeItem(at: item.directory) }
        do {
            if FileManager.default.fileExists(atPath: item.destination.path) {
                _ = try FileManager.default.replaceItemAt(item.destination, withItemAt: item.staged)
            } else {
                try FileManager.default.moveItem(at: item.staged, to: item.destination)
            }
        } catch {
            NSApp.presentError(error)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let item = downloads.removeValue(forKey: ObjectIdentifier(download)) {
            try? FileManager.default.removeItem(at: item.directory)
        }
    }
}
