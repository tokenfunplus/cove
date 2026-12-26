import AppKit
import Carbon
import Combine
import CoveLauncher
import ServiceManagement

enum VoiceNoteState {
    case idle, starting, recording, transcribing, readyToRetry
}

@MainActor
final class LauncherDesktopActions: ObservableObject {
    @Published private(set) var loginStatus = SMAppService.mainApp.status
    @Published private(set) var shortcutEnabled = false
    @Published private(set) var screenCaptureShortcutEnabled = false
    @Published private(set) var checkingForUpdates = false
    @Published private(set) var capturingScreen = false
    @Published private(set) var modelWorkActive: Bool?
    @Published private(set) var downloads: [LauncherDownload] = []
    @Published private(set) var cancellingDownloads: Set<String> = []
    @Published private(set) var voiceNoteState: VoiceNoteState = .idle
    @Published private var updateAvailability = UpdateAvailability()
    @Published private(set) var providerSetupRequired: Bool?
    @Published private(set) var backupActivity: String?

    let release = LauncherRelease(info: Bundle.main.infoDictionary ?? [:])
    private let launcher: LauncherStateMachine
    private let browser: BrowserOpening
    private let resources: Bundle
    private let updates: UpdateChecker
    private let service: BundledServiceManager
    private var checkingServiceStatus = false
    private var checkingModelTasks = false
    private var shortcut: GlobalChatShortcut?
    private var screenCaptureShortcut: GlobalChatShortcut?
    private var serviceObservation: AnyCancellable?
    private var panelReadiness: ServiceReadiness?
    private var voiceNoteWork: Task<Void, Never>?
    private var voiceNoteModel: LauncherTranscriptionModel?
    private var voiceNoteAudio: Data?
    private var voiceNoteTranscript: String?
    private lazy var voiceNoteRecorder = VoiceNoteRecorder { [weak self] result in
        self?.voiceNoteDidFinish(result)
    }
    private lazy var quickPanel = QuickPanelController(
        launchURL: { [weak launcher] in launcher?.quickPanelLaunchURL() },
        openChat: { [weak launcher] conversationID in
            guard let launcher else { return false }
            if let conversationID {
                guard let id = UUID(uuidString: conversationID) else { return false }
                return launcher.openConversationInBrowser(id)
            }
            return launcher.openChatOrRecover()
        },
        openProviderSettings: { [weak launcher] in launcher?.openChatOrRecover(destination: .providerSetup) ?? false },
        reauthorize: { [weak launcher] origin in await launcher?.refreshQuickPanelSession(expectedOrigin: origin) }
    )

    init(launcher: LauncherStateMachine, browser: BrowserOpening, resources: Bundle,
         service: BundledServiceManager, updates: UpdateChecker? = nil) {
        self.launcher = launcher
        self.browser = browser
        self.resources = resources
        self.service = service
        self.updates = updates ?? UpdateChecker(
            currentVersion: release.version,
            manifestURL: URL(string: Bundle.main.object(forInfoDictionaryKey: "CoveUpdateManifestURL") as? String
                ?? "https://github.com/tokenfunplus/cove/releases/latest/download/update.json")!,
            requester: URLSessionUpdateRequester()
        )
        shortcut = GlobalChatShortcut { [weak self] in
            self?.quickPanel.toggle()
        }
        screenCaptureShortcut = GlobalChatShortcut(
            modifiers: UInt32(controlKey | optionKey | shiftKey),
            identifier: 2
        ) { [weak self] in
            self?.captureToQuickPanel()
        }
        if UserDefaults.standard.bool(forKey: "GlobalChatShortcutEnabled") {
            do {
                try shortcut?.enable()
                shortcutEnabled = true
            } catch {
                // Keep the saved preference so a temporary conflict can recover on restart.
                shortcutEnabled = false
            }
        }
        if UserDefaults.standard.bool(forKey: "ScreenCaptureShortcutEnabled") {
            do {
                try screenCaptureShortcut?.enable()
                screenCaptureShortcutEnabled = true
            } catch {
                // Retain the saved choice if a different app currently owns the shortcut.
            }
        }
        serviceObservation = launcher.$state.removeDuplicates().sink { [weak self] state in
            Task { @MainActor in
                guard let self, self.launcher.state == state else { return }
                self.serviceStateChanged()
            }
        }
    }

    var launchAtLogin: Bool {
        loginStatus == .enabled || loginStatus == .requiresApproval
    }

    var availableUpdate: AppUpdate? { updateAvailability.update }

    func refreshLoginStatus() {
        loginStatus = SMAppService.mainApp.status
    }

    func refreshServiceStatus() {
        guard case let .ready(readiness) = launcher.state else {
            providerSetupRequired = nil
            return
        }
        guard !checkingServiceStatus else { return }
        checkingServiceStatus = true
        service.fetchStatus { [weak self] result in
            Task { @MainActor in
                guard let self else { return }
                self.checkingServiceStatus = false
                guard self.launcher.state == .ready(readiness) else { return }
                self.providerSetupRequired = try? result.get().providerSetupRequired
            }
        }
    }

    private func serviceStateChanged() {
        providerSetupRequired = nil
        modelWorkActive = nil
        downloads = []
        if case let .ready(readiness) = launcher.state {
            if let previous = panelReadiness, previous != readiness, previous.baseURL == readiness.baseURL {
                quickPanel.serviceDidChange(baseURL: nil)
            }
            panelReadiness = readiness
            quickPanel.serviceDidChange(baseURL: readiness.baseURL)
            if shortcutEnabled { quickPanel.prepare() }
        } else {
            panelReadiness = nil
            quickPanel.serviceDidChange(baseURL: nil)
            if voiceNoteState == .recording || voiceNoteState == .starting { cancelVoiceNote() }
        }
        refreshServiceStatus()
        refreshModelTasks()
    }

    func showQuickPanel() {
        // Present after the menu action returns so closing it cannot take focus back.
        DispatchQueue.main.async { [weak self] in self?.quickPanel.show() }
    }

    func stageImport(_ input: DesktopImport) throws {
        try quickPanel.stageImport(input)
        showQuickPanel()
    }

    func captureToQuickPanel() {
        guard case .ready = launcher.state, !capturingScreen else { return }
        capturingScreen = true
        // Start the picker after the menu closes and keep the panel out of the capture.
        Task { @MainActor in
            let restorePanel = quickPanel.hideForScreenCapture()
            defer { capturingScreen = false }
            let region: CapturedScreenRegion?
            do {
                region = try await ScreenRegionCapture.capture()
            } catch {
                showNotice("Screen capture unavailable.", detail: error.localizedDescription)
                region = nil
            }
            if let region {
                do {
                    let input = try DesktopImport(text: region.text, imagePNG: region.pngData, textIssue: region.textIssue)
                    try stageImport(input)
                    return
                } catch {
                    showNotice("Could not add the screenshot to Quick Panel.", detail: error.localizedDescription)
                }
            }
            if restorePanel { showQuickPanel() }
        }
    }

    func setLaunchAtLogin(_ enabled: Bool) {
        do {
            if enabled { try SMAppService.mainApp.register() }
            else { try SMAppService.mainApp.unregister() }
            refreshLoginStatus()
            if loginStatus == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
        } catch {
            refreshLoginStatus()
            showNotice("Launch at Login unavailable.", detail: "Manage Cove in System Settings > General > Login Items.")
        }
    }

    func setShortcutEnabled(_ enabled: Bool) {
        do {
            if enabled { try shortcut?.enable() }
            else { shortcut?.disable() }
            shortcutEnabled = enabled
            UserDefaults.standard.set(enabled, forKey: "GlobalChatShortcutEnabled")
            if enabled, case .ready = launcher.state { quickPanel.prepare() }
        } catch {
            showNotice("Shortcut unavailable.", detail: "Control-Option-C may already be used by another app.")
        }
    }

    func setScreenCaptureShortcutEnabled(_ enabled: Bool) {
        do {
            if enabled { try screenCaptureShortcut?.enable() }
            else { screenCaptureShortcut?.disable() }
            screenCaptureShortcutEnabled = enabled
            UserDefaults.standard.set(enabled, forKey: "ScreenCaptureShortcutEnabled")
        } catch {
            showNotice("Shortcut unavailable.", detail: "Control-Option-Shift-C may already be used by another app.")
        }
    }

    func refreshModelTasks() {
        guard case let .ready(readiness) = launcher.state, !checkingModelTasks else { return }
        checkingModelTasks = true
        Task { @MainActor [weak self] in
            guard let self else { return }
            defer { self.checkingModelTasks = false }
            let status = try? await self.service.modelTasks()
            guard self.launcher.state == .ready(readiness) else { return }
            self.modelWorkActive = status?.working
            self.downloads = status?.downloads ?? []
        }
    }

    func stopDownload(_ id: String) {
        guard cancellingDownloads.insert(id).inserted else { return }
        Task { @MainActor [weak self] in
            guard let self else { return }
            defer { self.cancellingDownloads.remove(id) }
            do {
                try await self.service.cancelModelDownload(id)
                self.downloads.removeAll { $0.id == id }
            } catch {
                self.showNotice("Cove could not stop this model download.")
            }
            self.refreshModelTasks()
        }
    }

    func openModelSettings() {
        launcher.openChatOrRecover(destination: .localModels)
    }

    func startVoiceNote() {
        guard case let .ready(readiness) = launcher.state, voiceNoteState == .idle else { return }
        voiceNoteState = .starting
        voiceNoteWork = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                let tasks = try await self.service.modelTasks()
                try Task.checkCancellation()
                guard self.launcher.state == .ready(readiness) else {
                    self.cancelVoiceNote()
                    return
                }
                guard let model = tasks.voiceNoteModel else {
                    self.cancelVoiceNote()
                    self.showVoiceModelSetup()
                    return
                }
                try await VoiceNoteRecorder.authorize()
                try Task.checkCancellation()
                try self.voiceNoteRecorder.start()
                self.voiceNoteModel = model
                self.voiceNoteState = .recording
            } catch {
                guard !Task.isCancelled else { return }
                self.cancelVoiceNote()
                self.showNotice("Cove could not start a voice note.", detail:
                    (error as? VoiceNoteRecordingError)?.localizedDescription ?? "")
            }
        }
    }

    func stopVoiceNote() {
        voiceNoteRecorder.stop()
    }

    func cancelVoiceNote() {
        voiceNoteWork?.cancel()
        voiceNoteWork = nil
        voiceNoteRecorder.cancel()
        voiceNoteModel = nil
        voiceNoteAudio = nil
        voiceNoteTranscript = nil
        voiceNoteState = .idle
    }

    func reviewVoiceNote() {
        if let text = voiceNoteTranscript {
            stageVoiceNoteTranscript(text)
            return
        }
        guard let audio = voiceNoteAudio, let model = voiceNoteModel else { return }
        voiceNoteState = .transcribing
        voiceNoteWork = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                let text = try await self.service.transcribeVoiceNote(audio, modelID: model.id)
                try Task.checkCancellation()
                guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                    self.cancelVoiceNote()
                    self.showNotice("Cove did not recognize speech in this voice note.")
                    return
                }
                self.voiceNoteAudio = nil
                self.voiceNoteTranscript = text
                self.stageVoiceNoteTranscript(text)
            } catch {
                guard !Task.isCancelled else { return }
                self.voiceNoteState = .readyToRetry
                self.showNotice("Cove could not transcribe this voice note.", detail:
                    "Check that the transcription model is installed, then try again from the menu bar.")
            }
        }
    }

    private func voiceNoteDidFinish(_ result: Result<Data, Error>) {
        guard voiceNoteState == .recording else { return }
        switch result {
        case let .success(audio):
            voiceNoteAudio = audio
            reviewVoiceNote()
        case .failure:
            cancelVoiceNote()
            showNotice("Cove could not finish recording the voice note.")
        }
    }

    private func stageVoiceNoteTranscript(_ text: String) {
        do {
            try stageImport(DesktopImport(text: text))
            cancelVoiceNote()
        } catch {
            voiceNoteState = .readyToRetry
            showNotice("Cove could not add the voice note to Quick Panel.", detail: error.localizedDescription)
        }
    }

    private func showVoiceModelSetup() {
        let alert = NSAlert()
        alert.messageText = text("Install a transcription model.")
        alert.informativeText = text("Choose a transcription model under On this Mac before recording a voice note.")
        alert.addButton(withTitle: text("Open On This Mac"))
        alert.addButton(withTitle: text("Later"))
        NSApplication.shared.activate(ignoringOtherApps: true)
        if alert.runModal() == .alertFirstButtonReturn { openModelSettings() }
    }

    func openReleaseNotes() { browser.open(release.releaseURL) }

    func openUserGuide() {
        browser.open(URL(string: "https://github.com/tokenfunplus/cove/blob/main/docs/user-guide.md")!)
    }

    func openIssueTracker() {
        browser.open(URL(string: "https://github.com/tokenfunplus/cove/issues/new")!)
    }

    func openDataFolder() {
        let path = ProcessInfo.processInfo.environment["COVE_DATA_DIR"]
        let directory = path.map { URL(fileURLWithPath: $0, isDirectory: true) }
            ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("cove", isDirectory: true)
        NSWorkspace.shared.open(directory)
    }

    func manageBackups(restore: Bool) {
        guard backupActivity == nil, launcher.state != .starting else { return }
        guard voiceNoteState == .idle, !capturingScreen, modelWorkActive != true, downloads.isEmpty else {
            showNotice("Finish active work before managing backups.",
                       detail: "Wait for the current reply, recording, capture or model download to finish.")
            return
        }
        let alert = NSAlert()
        alert.messageText = text(restore ? "Choose a backup to restore?" : "Back up Cove on this Mac?")
        alert.informativeText = text("Save open drafts first. Cove will stop the Local Service and disconnect open sessions. Local backups include chats, attachments, projects, saved work, privacy settings, Mini Apps and photos. Keys, downloaded models and browser preferences stay separate. Protect backups like the original data.")
        alert.addButton(withTitle: text(restore ? "Choose Backup" : "Back Up Now"))
        alert.addButton(withTitle: text("Cancel"))
        NSApplication.shared.activate(ignoringOtherApps: true)
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        backupActivity = text(restore ? "Loading backups…" : "Backing up…")
        Task { @MainActor in
            defer { backupActivity = nil }
            var restart = false
            if case .ready = launcher.state {
                restart = true
                if let tasks = try? await service.modelTasks(), tasks.working == true || !tasks.downloads.isEmpty {
                    showNotice("Finish active work before managing backups.")
                    return
                }
            }
            guard await launcher.beginBackup() else { return }
            var message: String?
            var detail = "Reopen Chat and Mini Apps from the Cove menu."
            do {
                if restore {
                    let items = try await service.offlineBackup(.list)
                    if items.isEmpty {
                        message = "No local backups found."
                    } else if let item = chooseBackup(items) {
                        backupActivity = text("Verifying and restoring…")
                        _ = try await service.offlineBackup(.restore(item.id))
                        restart = true
                        message = "Backup restored."
                        detail = "Your previous data is available under Restore Backup. Reopen Chat and review your settings before sharing content."
                    }
                } else {
                    _ = try await service.offlineBackup(.create)
                    message = "Local backup created."
                    detail = "Find this copy in Backups → Restore Backup. Reopen Chat from the Cove menu."
                }
            } catch {
                message = restore ? "Could not verify or restore this backup." : "Could not create a backup."
                detail = "Close other Cove services, check free space and access to your data folder, then retry. For a damaged backup, choose another copy."
            }
            backupActivity = text("Finishing…")
            await launcher.finishBackup(restart: restart)
            backupActivity = nil
            if restart, case .failed = launcher.state {
                showNotice(message ?? "Local Service unavailable.", detail: "The Local Service could not restart. Quit other Cove services and check free space, then use Retry and Open Chat.")
            } else if let message {
                showNotice(message, detail: detail)
            }
        }
    }

    private func chooseBackup(_ items: [LocalBackup]) -> LocalBackup? {
        let popup = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 420, height: 28), pullsDown: false)
        for item in items {
            let label: String
            switch item.reason {
            case .manual: label = text("Manual")
            case .upgrade: label = text("Before upgrade")
            case .restore: label = text("Before restore")
            }
            let date = item.created.formatted(date: .abbreviated, time: .standard)
            let size = ByteCountFormatter.string(fromByteCount: item.bytes, countStyle: .file)
            popup.menu?.addItem(withTitle: "\(date) · \(label) · \(size)", action: nil, keyEquivalent: "")
        }
        popup.selectItem(at: 0)
        popup.setAccessibilityLabel(text("Local backup"))
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = text("Replace your current Cove data?")
        alert.informativeText = text("Cove will verify this copy before replacing your saved work, project privacy settings and Mini App permissions. Current data will become a separate backup. Only restore a copy you trust.")
        alert.accessoryView = popup
        alert.addButton(withTitle: text("Cancel"))
        alert.addButton(withTitle: text("Verify and Restore"))
        NSApplication.shared.activate(ignoringOtherApps: true)
        guard alert.runModal() == .alertSecondButtonReturn, items.indices.contains(popup.indexOfSelectedItem) else { return nil }
        return items[popup.indexOfSelectedItem]
    }

    func copyDiagnostics() {
        let report = launcherDiagnosticReport(
            release: release, state: launcher.state,
            launchAtLogin: launchAtLogin, shortcutEnabled: shortcutEnabled
        )
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(report, forType: .string)
    }

    func showAbout() {
        NSApplication.shared.activate(ignoringOtherApps: true)
        NSApplication.shared.orderFrontStandardAboutPanel(options: [
            .applicationName: "Cove",
            .applicationVersion: release.version,
            .version: release.build,
            .credits: NSAttributedString(string: text("Release Notes"), attributes: [.link: release.releaseURL]),
        ])
    }

    func restart() {
        do { try launcher.restart() }
        catch { showNotice("Local Service unavailable.", detail: "Try restarting Cove.") }
    }

    func openAvailableUpdate() {
        if let availableUpdate { browser.open(availableUpdate.downloadURL) }
    }

    func checkForUpdates(channel: UpdateChannel = .stable) {
        guard !checkingForUpdates else { return }
        checkingForUpdates = true
        updates.check(channel: channel) { [weak self] result in
            Task { @MainActor in
                guard let self else { return }
                self.checkingForUpdates = false
                switch result {
                case let .success(update?):
                    self.updateAvailability.record(update, channel: channel)
                    let alert = NSAlert()
                    alert.messageText = self.text("Update Available")
                    alert.informativeText = String(format: self.text("A new version %@ is available."), update.version)
                    alert.addButton(withTitle: self.text("Open Download Page"))
                    alert.addButton(withTitle: self.text("Later"))
                    NSApplication.shared.activate(ignoringOtherApps: true)
                    if alert.runModal() == .alertFirstButtonReturn { self.browser.open(update.downloadURL) }
                case .success(nil):
                    self.updateAvailability.record(nil, channel: channel)
                    self.showNotice(channel == .beta ? "No newer beta or stable release was found." : "Cove is up to date.")
                case let .failure(error):
                    let alert = NSAlert()
                    alert.messageText = self.text("Update check unavailable.")
                    alert.informativeText = self.text(error as? UpdateError == .channelUnavailable
                        ? "No release metadata is available for this channel. You can browse official releases."
                        : "Check your connection or browse official releases to find an update.")
                    alert.addButton(withTitle: self.text("Open Releases"))
                    alert.addButton(withTitle: self.text("Later"))
                    NSApplication.shared.activate(ignoringOtherApps: true)
                    if alert.runModal() == .alertFirstButtonReturn {
                        self.browser.open(URL(string: "https://github.com/tokenfunplus/cove/releases")!)
                    }
                }
            }
        }
    }

    private func text(_ key: String) -> String {
        String(localized: String.LocalizationValue(key), bundle: resources)
    }

    private func showNotice(_ title: String, detail: String = "") {
        let alert = NSAlert()
        alert.messageText = text(title)
        alert.informativeText = text(detail)
        NSApplication.shared.activate(ignoringOtherApps: true)
        alert.runModal()
    }
}
