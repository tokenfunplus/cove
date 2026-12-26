import AppKit
import SwiftUI
import CoveLauncher
import ServiceManagement

@main
struct CoveLauncherApp: App {
    @StateObject private var launcher: LauncherStateMachine
    @StateObject private var desktop: LauncherDesktopActions
    @StateObject private var phone: PhoneAccessPanel
    @NSApplicationDelegateAdaptor(LauncherApplicationDelegate.self) private var applicationDelegate

    init() {
        let service = BundledServiceManager(
            executableURL: bundledServiceURL(),
            insecureFileSecretStore: insecureFileSecretStoreEnabled()
        )
        let browser = launchBrowser()
        let stateMachine = LauncherStateMachine(service: service, browser: browser)
        service.onUnexpectedExit = { [weak stateMachine] in
            Task { @MainActor in
                stateMachine?.serviceExited()
            }
        }
        _launcher = StateObject(wrappedValue: stateMachine)
        let phonePanel = PhoneAccessPanel(service: service, launcher: stateMachine)
        _phone = StateObject(wrappedValue: phonePanel)
        let desktopActions = LauncherDesktopActions(
            launcher: stateMachine, browser: browser, resources: launcherResourceBundle, service: service
        )
        _desktop = StateObject(wrappedValue: desktopActions)
        applicationDelegate.phonePanel = phonePanel
        applicationDelegate.service = service
        applicationDelegate.launcher = stateMachine
        applicationDelegate.desktop = desktopActions
    }

    var body: some Scene {
        MenuBarExtra {
            Group {
                Text("Cove · \(statusText)").font(.headline)

                if canRetry {
                    Button(localized("Retry and Open Chat")) { launcher.openChatOrRecover() }
                }

                Divider()

                if isReady && desktop.providerSetupRequired == true {
                    Button {
                        desktop.openModelSettings()
                    } label: {
                        Label(localized("Set Up Local Models…"), systemImage: "desktopcomputer")
                    }
                    Button {
                        launcher.openChatOrRecover(destination: .providerSetup)
                    } label: {
                        Label(localized("Set Up Provider…"), systemImage: "key")
                    }
                }

                Button {
                    desktop.showQuickPanel()
                } label: {
                    Label(localized("Open Quick Panel"), systemImage: "macwindow")
                }
                .disabled(isStarting)

                Button {
                    desktop.captureToQuickPanel()
                } label: {
                    Label(localized("Capture Area to Quick Panel…"), systemImage: "viewfinder")
                }
                .disabled(!isReady || desktop.capturingScreen)

                Button {
                    desktop.openPhotoPicker()
                } label: {
                    Label(localized("Import from Photos…"), systemImage: "photo.on.rectangle")
                }
                .disabled(isStarting)

                voiceNoteMenu

                Button {
                    launcher.openChatOrRecover()
                } label: {
                    Label(localized("Open Chat"), systemImage: "bubble.left.and.bubble.right")
                }
                .keyboardShortcut("o")
                .disabled(isStarting)

                Button("Mini Apps…") { launcher.openChatOrRecover(destination: .apps) }
                    .disabled(isStarting)

                Button(phone.connected ? "Phone Connected…" : "Pair a Phone…") { phone.show() }
                    .disabled(!isReady)
                if Bundle.main.bundleIdentifier == "io.github.tokenfunplus.cove.morsel.local" {
                    Button("Daily Reminder…") { Task { await DiaryReminder.configure() } }
                }
                if phone.connected {
                    Button("Disconnect Phone") { phone.stop() }
                }

                Button {
                    launcher.openChatOrRecover(destination: .newChat)
                } label: {
                    Label(localized("New Chat"), systemImage: "square.and.pencil")
                }
                .keyboardShortcut("n")
                .disabled(isStarting)

                Divider()

                modelDownloadsMenu

                Button {
                    launcher.openChatOrRecover(destination: .settings)
                } label: {
                    Label(localized("Settings…"), systemImage: "gearshape")
                }
                .keyboardShortcut(",")
                .disabled(isStarting)

                Menu(localized("Launcher Settings")) {
                    Toggle(localized("Launch at Login"), isOn: Binding(
                        get: { desktop.launchAtLogin },
                        set: { desktop.setLaunchAtLogin($0) }
                    ))
                    if desktop.loginStatus == .requiresApproval {
                        Button(localized("Allow Launch at Login…")) {
                            SMAppService.openSystemSettingsLoginItems()
                        }
                    }
                    Toggle(localized("Quick Panel Shortcut: ⌃⌥C"), isOn: Binding(
                        get: { desktop.shortcutEnabled },
                        set: { desktop.setShortcutEnabled($0) }
                    ))
                    Toggle(localized("Capture Area Shortcut: ⌃⌥⇧C"), isOn: Binding(
                        get: { desktop.screenCaptureShortcutEnabled },
                        set: { desktop.setScreenCaptureShortcutEnabled($0) }
                    ))
                }

                Menu(localized("Backups")) {
                    Button(localized("Back Up Now…")) { desktop.manageBackups(restore: false) }
                        .disabled(!isReady)
                    Button(localized("Restore Backup…")) { desktop.manageBackups(restore: true) }
                }
                .disabled(isStarting || desktop.backupActivity != nil)

                Menu(localized("Troubleshooting")) {
                    Button(localized("Restart Local Service")) { desktop.restart() }
                        .disabled(isStarting)
                    Button(localized("Copy Diagnostics")) { desktop.copyDiagnostics() }
                    Button(localized("Open Data Folder")) { desktop.openDataFolder() }
                }

                Divider()

                Menu(updateMenuTitle) {
                    if desktop.availableUpdate != nil {
                        Button(localized("Open Download Page")) { desktop.openAvailableUpdate() }
                        Divider()
                    }
                    Button(localized("Check Stable Releases…")) { desktop.checkForUpdates() }
                        .disabled(desktop.checkingForUpdates)
                    Button(localized("Check Beta Releases…")) { desktop.checkForUpdates(channel: .beta) }
                        .disabled(desktop.checkingForUpdates)
                }
                Menu(localized("Help & Feedback")) {
                    Button(localized("User Guide")) { desktop.openUserGuide() }
                    Button(localized("Report an Issue…")) { desktop.openIssueTracker() }
                }
                Button(localized("About Cove")) { desktop.showAbout() }

                Divider()

                Button(localized("Quit Cove")) {
                    desktop.cancelVoiceNote()
                    launcher.quit()
                    NSApplication.shared.terminate(nil)
                }
                .keyboardShortcut("q")
            }
            .onAppear {
                desktop.refreshLoginStatus()
                desktop.refreshServiceStatus()
                desktop.refreshModelTasks()
            }
            .onReceive(Timer.publish(every: 15, on: .main, in: .common).autoconnect()) { _ in
                desktop.refreshServiceStatus()
            }
            .onReceive(Timer.publish(every: 2, on: .main, in: .common).autoconnect()) { _ in
                desktop.refreshModelTasks()
            }
            .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
                desktop.refreshLoginStatus()
                desktop.refreshServiceStatus()
                desktop.refreshModelTasks()
            }
        } label: {
            if desktop.voiceNoteState == .recording {
                Image(systemName: "mic.fill")
                    .accessibilityLabel(localized("Cove is recording a voice note"))
            } else {
                LauncherMenuBarIcon(bundle: launcherResourceBundle)
                    .accessibilityLabel("Cove")
            }
        }
        .menuBarExtraStyle(.menu)
    }

    @ViewBuilder
    private var voiceNoteMenu: some View {
        switch desktop.voiceNoteState {
        case .idle:
            Button {
                desktop.startVoiceNote()
            } label: {
                Label(localized("Record Voice Note…"), systemImage: "mic")
            }
            .disabled(!isReady)
        case .starting:
            Text(localized("Preparing voice note…"))
            Button(localized("Cancel Voice Note")) { desktop.cancelVoiceNote() }
        case .recording:
            Button {
                desktop.stopVoiceNote()
            } label: {
                Label(localized("Stop Recording and Transcribe"), systemImage: "stop.circle")
            }
            Button(localized("Discard Voice Note")) { desktop.cancelVoiceNote() }
        case .transcribing:
            Text(localized("Transcribing voice note…"))
            Button(localized("Cancel Voice Note")) { desktop.cancelVoiceNote() }
        case .readyToRetry:
            Button(localized("Retry Voice Note")) { desktop.reviewVoiceNote() }
                .disabled(!isReady)
            Button(localized("Discard Voice Note")) { desktop.cancelVoiceNote() }
        }
    }

    @ViewBuilder
    private var modelDownloadsMenu: some View {
        if desktop.downloads.isEmpty {
            Button {
                desktop.openModelSettings()
            } label: {
                Label(localized("Model Downloads…"), systemImage: "arrow.down.circle")
            }
            .disabled(isStarting)
        } else {
            Menu(localized("Model Downloads")) {
                ForEach(desktop.downloads) { download in
                    Text(modelDownloadStatus(download))
                    Button(String(format: localized("Stop %@"), download.name)) {
                        desktop.stopDownload(download.id)
                    }
                    .disabled(desktop.cancellingDownloads.contains(download.id))
                }
                Divider()
                Button(localized("Open On This Mac")) { desktop.openModelSettings() }
            }
        }
    }

    private func modelDownloadStatus(_ download: LauncherDownload) -> String {
        guard let progress = download.progress else { return download.name }
        let status = progress >= 1 ? localized("Verifying and installing") : progress.formatted(.percent)
        return "\(download.name) · \(status)"
    }

    private var isReady: Bool {
        if case .ready = launcher.state {
            return true
        }
        return false
    }

    private var statusText: String {
        if let activity = desktop.backupActivity { return activity }
        switch launcher.state {
        case .stopped:
            return localized("Stopped")
        case .starting:
            return localized(launcher.preparingUpgradeBackup ? "Backing up before upgrade…" : "Starting…")
        case .ready:
            var activity: [String] = []
            if desktop.modelWorkActive == true { activity.append(localized("Model task running")) }
            if !desktop.downloads.isEmpty {
                activity.append(desktop.downloads.count == 1
                    ? modelDownloadStatus(desktop.downloads[0])
                    : String(format: localized("%lld model downloads"), Int64(desktop.downloads.count)))
            }
            if !activity.isEmpty { return activity.joined(separator: " · ") }
            return localized(desktop.providerSetupRequired == true ? "Set Up Required" : "Ready")
        case .failed:
            return localized("Unavailable")
        }
    }

    private var isStarting: Bool {
        if case .starting = launcher.state { return true }
        return false
    }

    private var canRetry: Bool {
        switch launcher.state {
        case .stopped, .failed: return true
        case .starting, .ready: return false
        }
    }

    private var updateMenuTitle: String {
        if desktop.checkingForUpdates { return localized("Checking for Updates…") }
        return localized(desktop.availableUpdate == nil ? "Check for Updates" : "Update Available…")
    }
}

private final class WorkspaceBrowser: BrowserOpening {
    func open(_ url: URL) {
        NSWorkspace.shared.open(url)
    }
}

private final class PackageAcceptanceBrowser: BrowserOpening {
    func open(_ url: URL) {
        let output = "COVE_PACKAGE_ACCEPTANCE_BROWSER_URL=\(url.absoluteString)\n"
        FileHandle.standardOutput.write(Data(output.utf8))
    }
}

private func launchBrowser() -> BrowserOpening {
    if ProcessInfo.processInfo.environment["COVE_PACKAGE_ACCEPTANCE_TEST"] == "1" {
        return PackageAcceptanceBrowser()
    }
    return WorkspaceBrowser()
}

private func bundledServiceURL() -> URL {
    if let bundled = Bundle.main.url(forResource: "cove-local-service", withExtension: nil) {
        return bundled
    }
    if let override = ProcessInfo.processInfo.environment["COVE_LOCAL_SERVICE_PATH"] {
        return URL(fileURLWithPath: override)
    }
    return URL(fileURLWithPath: "cove-local-service", relativeTo: URL(fileURLWithPath: FileManager.default.currentDirectoryPath))
}

private func insecureFileSecretStoreEnabled() -> Bool {
    Bundle.main.object(forInfoDictionaryKey: "CoveInsecureFileSecretStore") as? Bool == true
}

private func localized(_ key: String) -> String {
    String(localized: String.LocalizationValue(key), bundle: launcherResourceBundle)
}

private let launcherResourceBundle: Bundle = {
    guard let resourceURL = Bundle.main.resourceURL,
          let bundle = Bundle(url: resourceURL.appendingPathComponent("CoveLauncher_CoveLauncherApp.bundle"))
    else {
        return .main
    }
    return bundle
}()
