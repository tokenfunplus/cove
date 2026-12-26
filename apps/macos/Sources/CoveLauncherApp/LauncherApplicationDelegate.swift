import AppKit
import Carbon
import CoveLauncher

@MainActor
final class LauncherApplicationDelegate: NSObject, NSApplicationDelegate {
    var launcher: LauncherStateMachine?
    weak var service: BundledServiceManager?
    private var openedDesktopContent = false
    private lazy var miniAppWindows = MiniAppWindows(
        launch: { [weak self] id, view in self?.launcher?.miniAppWindowLaunchURL(id, view: view) },
        stageReference: { [weak self] text in
            guard let desktop = self?.desktop else { throw DesktopIntakeError.unavailable }
            try desktop.stageImport(DesktopImport(text: text))
        }
    )

    func application(_ application: NSApplication, open urls: [URL]) {
        guard let url = urls.first else { return }
        if url.isFileURL {
            guard urls.count == 1 else {
                miniAppNotice("Open one Cove file at a time.")
                return
            }
            openDesktopFile(url)
            return
        }
        if let link = ExtensionHandoffLink(url) {
            guard urls.count == 1 else { return }
            openedDesktopContent = true
            if launcher?.openExtensionHandoff(link) != true {
                miniAppNotice("Cove could not open this link. Once Cove is ready, try again from Ask Cove in Chrome.")
            }
            return
        }
        guard let link = MiniAppLink(url) else { return }
        if case let .window(id, view) = link {
            openedDesktopContent = true
            miniAppWindows.open(id, view: view)
            return
        }
        if case let .pick(id) = link {
            guard let service else { return }
            Task { await pickMiniAppText(id, service: service) }
        } else {
            if launcher?.openMiniApp(link) != true {
                miniAppNotice("Cove could not open this app. Reopen Cove and try the link again.")
            }
        }
    }

    private func openDesktopFile(_ url: URL) {
        switch url.pathExtension.lowercased() {
        case "coveapp":
            guard let launcher, let service else { return }
            openedDesktopContent = true
            Task { await reviewMiniAppPackage(url, launcher: launcher, service: service) }
        case "covedraft":
            guard let desktop else { return }
            openedDesktopContent = true
            do {
                try TerminalDraftHandoff.consume(url) { text in
                    try desktop.stageImport(DesktopImport(text: text))
                }
            } catch DesktopIntakeError.queueFull {
                miniAppNotice("Review or dismiss a pending import in Quick Panel. Then reopen the terminal draft from the path shown in Terminal.")
            } catch {
                miniAppNotice(error.localizedDescription)
            }
        default:
            break
        }
    }

    weak var phonePanel: PhoneAccessPanel?
    private var showPairing: Bool { ProcessInfo.processInfo.environment["COVE_START_PHONE_SETUP"] == "1" }
    weak var desktop: LauncherDesktopActions?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let event = NSAppleEventManager.shared().currentAppleEvent
        let launchReason = event?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue
        let isDefaultLaunch = (notification.userInfo?[NSApplication.launchIsDefaultUserInfoKey] as? Bool) != false
        NSApp.servicesProvider = self
        let opensWindow = isDefaultLaunch && launchReason != keyAELaunchedAsServiceItem && !openedDesktopContent
        let login = launchReason == keyAELaunchedAsLogInItem
        let opensApps = ProcessInfo.processInfo.environment["COVE_START_IN_APPS"] == "1" && opensWindow && !login
        Task { @MainActor in
            await launcher?.startBundledAtLaunch(opensChat: opensWindow && !login && !opensApps)
            if opensApps, case .ready = launcher?.state {
                launcher?.openChatOrRecover(destination: .apps)
                if showPairing { phonePanel?.show() }
            }
        }
    }

    @objc(askCoveAboutFile:userData:error:)
    func askCoveAboutFile(_ pasteboard: NSPasteboard, userData: String?, error: AutoreleasingUnsafeMutablePointer<NSString?>?) {
        do {
            guard let desktop else { throw DesktopIntakeError.unavailable }
            let files = pasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]
            guard let files, files.count == 1 else { throw DesktopIntakeError.unsupportedFile }
            let file = try DesktopDraftFile(url: files[0])
            try desktop.stageImport(DesktopImport(text: "", file: file))
        } catch let failure {
            error?.pointee = failure.localizedDescription as NSString
        }
    }

    @objc(askCove:userData:error:)
    func askCove(_ pasteboard: NSPasteboard, userData: String?, error: AutoreleasingUnsafeMutablePointer<NSString?>?) {
        do {
            guard let desktop else { throw DesktopIntakeError.unavailable }
            guard let text = pasteboard.string(forType: .string) else { throw DesktopIntakeError.emptySelection }
            try desktop.stageImport(DesktopImport(text: text))
        } catch let failure {
            error?.pointee = failure.localizedDescription as NSString
        }
    }

    @objc(sendToMiniApp:userData:error:)
    func sendToMiniApp(_ pasteboard: NSPasteboard, userData: String?, error: AutoreleasingUnsafeMutablePointer<NSString?>?) {
        guard let text = pasteboard.string(forType: .string), !text.isEmpty, text.utf8.count <= 60000,
              let launcher, let service else {
            error?.pointee = "Select up to 60,000 bytes of text and reopen Cove." as NSString
            return
        }
        Task { await chooseMiniAppForSelection(text, launcher: launcher, service: service) }
    }

    func applicationWillTerminate(_ notification: Notification) {
        desktop?.cancelVoiceNote()
        launcher?.stop()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if showPairing {
            if launcher?.ensureReady() == true { phonePanel?.show() }
        } else {
            launcher?.openChatOrRecover()
        }
        return false
    }
}
