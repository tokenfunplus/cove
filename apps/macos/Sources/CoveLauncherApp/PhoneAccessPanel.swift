import AppKit
import CoreImage.CIFilterBuiltins
import CoreWLAN
import CoveLauncher
import Network
import SwiftUI
import UniformTypeIdentifiers

// Share the verified public certificate alone. No pairing URL or control response is exported.
private struct PhoneCertificateFile: Transferable {
    static let contentType = UTType(filenameExtension: "cer") ?? .data
    static let name = "Cove-Local-HTTPS.cer"
    let data: Data

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: contentType) { $0.data }
            .suggestedFileName(name)
    }
}

@MainActor
final class PhoneAccessPanel: NSObject, ObservableObject, NSWindowDelegate {
    private let service: BundledServiceManager
    private weak var launcher: LauncherStateMachine?
    private var window: NSWindow?
    @Published private var poll: Task<Void, Never>?
    @Published private var preparation: Task<Void, Never>?
    private var approval: Task<Void, Never>?
    private var monitor: NWPathMonitor?
    private var previousPath: NWPath?
    private var epoch = UUID()
    fileprivate let localOnly = ProcessInfo.processInfo.environment["COVE_PHONE_LOCAL_ONLY"] == "1"
    @Published fileprivate var setup = PhonePairingSetup()
    @Published fileprivate var status: PhoneStatus?
    @Published fileprivate var selection = PhoneAccessSelection()
    @Published fileprivate var message = ""
    @Published fileprivate var submitted = false
    @Published fileprivate var stopping = false
    var connected: Bool { status?.state == "connected" }
    fileprivate var preparing: Bool { preparation != nil }
    fileprivate var starting: Bool { poll != nil && status == nil }

    init(service: BundledServiceManager, launcher: LauncherStateMachine) {
        self.service = service
        self.launcher = launcher
        super.init()
        if localOnly { setup = PhonePairingSetup(mode: .local) }
        let workspace = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification,
                     NSWorkspace.screensDidSleepNotification] {
            workspace.addObserver(self, selector: #selector(interrupted), name: name, object: nil)
        }
        DistributedNotificationCenter.default().addObserver(
            self, selector: #selector(interrupted), name: Notification.Name("com.apple.screenIsLocked"), object: nil
        )
    }

    @objc private func interrupted(_ notification: Notification) {
        guard poll != nil || stopping || preparing else { return }
        let reason: String
        switch notification.name {
        case NSWorkspace.sessionDidResignActiveNotification: reason = "userSwitch"
        case NSWorkspace.willSleepNotification, NSWorkspace.screensDidSleepNotification: reason = "sleep"
        default: reason = "lock"
        }
        stop(reason: reason)
        message = errorMessage(reason)
    }

    func show() {
        if window == nil {
            let panel = NSWindow(contentRect: NSRect(origin: .zero, size: PhoneAccessView.size),
                                 styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
            panel.title = "Cove · Phone Access"
            panel.delegate = self
            panel.isReleasedWhenClosed = false
            panel.sharingType = .none
            panel.contentView = NSHostingView(rootView: PhoneAccessView(panel: self))
            panel.center()
            window = panel
        }
        NSApp.activate(ignoringOtherApps: true)
        if window?.isMiniaturized == true { window?.deminiaturize(nil) }
        window?.makeKeyAndOrderFront(nil)
    }

    func windowWillClose(_ notification: Notification) {
        stop(reason: "window")
        setup = PhonePairingSetup(mode: localOnly ? .local : .standard)
        message = ""
    }

    fileprivate func choose(_ mode: PhonePairingMode) {
        guard poll == nil, !stopping, !localOnly || mode == .local else { return }
        epoch = UUID()
        preparation?.cancel()
        preparation = nil
        setup = PhonePairingSetup(mode: mode)
        message = ""
        guard mode == .local else { return }
        prepareLocal()
    }

    fileprivate func prepareLocal(refreshing previous: PhoneCertificate? = nil, showCode: Bool = false) {
        guard setup.mode == .local, !stopping, poll == nil, !preparing else { return }
        guard let name = CWWiFiClient.shared().interface()?.interfaceName else {
            message = errorMessage("network")
            return
        }
        let current = epoch
        preparation = Task {
            guard current == epoch, !Task.isCancelled else { return }
            let result = try? await service.phoneControl(.prepare(interface: name))
            guard current == epoch, !Task.isCancelled else { return }
            preparation = nil
            guard let result, result.state == "ready" else {
                message = errorMessage(result?.state ?? "unavailable")
                return
            }
            guard let certificate = PhoneCertificate(prepared: result, interface: name) else {
                message = errorMessage("certificate")
                return
            }
            setup = PhonePairingSetup(mode: .local, certificate: certificate)
            if showCode { begin() } else if let previous {
                if previous == certificate {
                    begin()
                } else {
                    message = "The certificate changed. Remove the old one and verify the new fingerprint before pairing."
                }
            }
        }
    }

    fileprivate func saveCertificate() {
        guard let window, let certificate = setup.certificate else { return }
        let current = epoch
        let panel = NSSavePanel()
        panel.nameFieldStringValue = PhoneCertificateFile.name
        panel.allowedContentTypes = [PhoneCertificateFile.contentType]
        panel.isExtensionHidden = false
        panel.beginSheetModal(for: window) { [weak self] response in
            guard let self, self.epoch == current, response == .OK, let url = panel.url else { return }
            do {
                try certificate.der.write(to: url, options: .atomic)
                self.message = ""
            } catch {
                self.message = "Could not save the certificate. Choose a different location."
            }
        }
    }

    private func errorMessage(_ state: String) -> String {
        switch state {
        case "phone": return "Disconnected on the phone."
        case "lock": return "Phone access stopped when this Mac locked."
        case "sleep": return "Phone access stopped when the Mac or its display went to sleep."
        case "userSwitch": return "Phone access stopped when the Mac user changed."
        case "idle": return "No activity for 15 minutes. Pair again to continue."
        case "duration": return "The two-hour session ended. Pair again to continue."
        case "silence": return "No phone response for five minutes. Check Wi-Fi and pair again."
        case "launcher": return "The Launcher stopped reaching the Local Service. Pair again."
        case "permissions": return "A shared app or its permissions changed. Review access and pair again."
        case "request": return "A phone request was rejected. Check saved changes before pairing again."
        case "network": return "Connect this Mac to a private Wi-Fi network, then try again."
        case "certificate": return "Could not verify the local certificate. Check Keychain access and prepare it again."
        case "addressChanged": return "Wi-Fi address changed. Remove the old certificate from your phone and prepare a new one."
        case "unavailable": return "Phone access is unavailable. Check the Local Service and try again."
        case "empty": return "Install a local chat model or an eligible Mini App on this Mac first."
        case "busy": return "Another pairing is active. Disconnect it or wait a moment before trying again."
        case "expired", "invitation": return "The code expired. Show a new QR code to try again."
        default: return "Connection ended. Check Wi-Fi and show a new QR code."
        }
    }

    fileprivate func begin() {
        guard poll == nil, !stopping, !preparing, setup.ready else { return }
        guard let name = CWWiFiClient.shared().interface()?.interfaceName else {
            message = errorMessage("network")
            return
        }
        guard let start = setup.start(interface: name) else {
            setup = PhonePairingSetup(mode: setup.mode)
            message = errorMessage("addressChanged")
            return
        }
        epoch = UUID()
        let current = epoch
        selection = PhoneAccessSelection()
        status = nil
        message = ""
        let path = NWPathMonitor(requiredInterfaceType: .wifi)
        previousPath = nil
        path.pathUpdateHandler = { [weak self] update in
            Task { @MainActor in
                guard let self, self.epoch == current else { return }
                // Keep the last verified path during a brief outage. The service
                // still owns the deadline, bound interface and address checks.
                if update.status != .satisfied && self.connected { return }
                if update.status != .satisfied || (self.previousPath != nil && self.previousPath != update) {
                    self.stop(reason: "network")
                    self.message = "The Wi-Fi path changed. Check the network and pair again."
                } else {
                    self.previousPath = update
                }
            }
        }
        monitor = path
        path.start(queue: .main)
        poll = Task {
            var request = start
            do {
                while !Task.isCancelled && epoch == current {
                    let starting = status == nil
                    let next = try await service.phoneControl(request)
                    guard epoch == current else {
                        // Only start can return a previously unknown attempt to clean up.
                        if starting && !next.attempt.isEmpty {
                            _ = try? await service.phoneControl(.stop(attempt: next.attempt))
                        }
                        return
                    }
                    if let attempt = status?.attempt, !next.attempt.isEmpty, attempt != next.attempt {
                        stop()
                        message = errorMessage("unavailable")
                        return
                    }
                    if !submitted || next.state != "compare" {
                        if next.state == "compare", status?.attempt != next.attempt || status?.code != next.code {
                            selection = PhoneAccessSelection(comparison: next)
                            if localOnly { selection.model = "" }
                        }
                        status = next
                    }
                    switch next.state {
                    case "starting", "scan", "compare", "approving", "connected":
                        guard !next.attempt.isEmpty, next.mode == nil || next.mode == setup.mode,
                              next.state != "scan" || setup.acceptsInvitation(next) else {
                            stop()
                            message = "Could not verify the pairing address. Try again."
                            return
                        }
                    default:
                        stop()
                        message = errorMessage(next.reason ?? next.state)
                        return
                    }
                    request = .status(attempt: next.attempt)
                    try await Task.sleep(nanoseconds: 1_000_000_000)
                }
            } catch {
                guard epoch == current else { return }
                stop()
                message = "Cove could not reach the Local Service."
            }
        }
    }

    fileprivate func approve() {
        guard let status, !submitted, let request = selection.approval(for: status) else { return }
        submitted = true
        let current = epoch
        approval = Task {
            guard epoch == current, !Task.isCancelled else { return }
            let result = try? await service.phoneControl(request)
            guard epoch == current, !Task.isCancelled else { return }
            approval = nil
            guard let result, result.attempt == status.attempt,
                  result.state == "approving" || result.state == "connected" else {
                stop()
                message = "Could not confirm access. Pair again to review permissions."
                return
            }
            if !connected { self.status = result }
        }
    }

    func stop(takeOver: Bool = false, refresh: Bool = false, reason: String? = nil) {
        epoch = UUID()
        let current = epoch
        preparation?.cancel()
        preparation = nil
        guard !stopping, let pending = poll else { return }
        let attempt = status?.attempt
        // A local start consumes the prepared identity, even if no invitation was issued.
        let previous = setup.certificate
        setup = PhonePairingSetup(mode: setup.mode)
        // Let an in-flight start finish so it can revoke the attempt it created.
        if attempt != nil { pending.cancel() }
        poll = nil
        approval?.cancel()
        approval = nil
        monitor?.cancel()
        monitor = nil
        submitted = false
        stopping = true
        status = nil
        selection = PhoneAccessSelection()
        message = "Phone access is off."
        Task {
            var restart = false
            defer {
                stopping = false
                if restart && epoch == current {
                    if setup.mode == .local {
                        message = ""
                        prepareLocal(refreshing: previous)
                    } else {
                        begin()
                    }
                }
            }
            guard let attempt, !attempt.isEmpty else {
                await pending.value
                return
            }
            do {
                let final = try await service.phoneControl(.stop(attempt: attempt, reason: reason))
                restart = refresh && final.state == "off"
                if epoch == current, takeOver, let id = UUID(uuidString: final.conversation) {
                    _ = launcher?.openConversationInBrowser(id)
                    window?.close()
                }
            } catch {
                if epoch == current { message = "Could not confirm disconnection. The local access lease expires in ten seconds." }
            }
        }
    }
}

private struct PhoneAccessView: View {
    static let size = NSSize(width: 480, height: 620)
    @ObservedObject var panel: PhoneAccessPanel
    @State private var customize = false
    @State private var textAttempt: String?
    @ViewBuilder private var shortcuts: some View {
        if let path = ProcessInfo.processInfo.environment["COVE_PHONE_SHORTCUTS_DIR"] {
            Button("Show Shortcuts") {
                let file = URL(fileURLWithPath: path).appendingPathComponent("Morsel Sync Steps.shortcut")
                NSWorkspace.shared.activateFileViewerSelecting([file])
            }
            Text("For Apple Health, AirDrop Morsel Sync Steps once. Start each sync from Apple Health in Morsel.")
                .font(.callout).foregroundStyle(.secondary)
        }
    }

    var body: some View {
        VStack(spacing: 14) {
            if let status = panel.status {
                Text((status.mode ?? panel.setup.mode).title).font(.headline).foregroundStyle(.secondary)
                switch status.state {
                case "scan":
                    Text("Pair a phone").font(.title)
                    Text("Scan on the same Wi-Fi. Check the address on your phone and stop if you see a certificate warning.")
                    if let image = qr(status.url) {
                        Image(nsImage: image).interpolation(.none).resizable().frame(width: 238, height: 238)
                            .padding(14).background(.white)
                    }
                    Text(URL(string: status.url)?.host ?? "").font(.headline)
                    Text(Date(timeIntervalSince1970: TimeInterval(status.expires)), style: .timer).monospacedDigit()
                    Button("Refresh QR Code") { panel.stop(refresh: true) }
                case "compare":
                    Text("Do the codes match?").font(.title)
                    Text("Match the digits on your phone, then select what to share. Leave chat off to open a single Mini App directly.")
                    Text(status.code).font(.system(size: 38, weight: .medium, design: .monospaced))
                    if panel.localOnly, let quick = panel.selection.quickSelection(
                        for: status, allowGeneration: textAttempt == status.attempt
                    ), !customize {
                        let app = quick.apps[0]
                        Text("Read " + app.name + " data on this Mac. Chat stays off.")
                        if let model = app.generationModel {
                            Toggle("Local AI text · " + model, isOn: Binding(
                                get: { textAttempt == status.attempt },
                                set: { textAttempt = $0 ? status.attempt : nil }
                            ))
                            .toggleStyle(.switch)
                            .disabled(panel.submitted)
                        }
                        if app.allowVision { Label("Recognize photos on this Mac", systemImage: "photo") }
                        if app.allowHealth { Label("Start five-minute Wi-Fi transfers from Shortcuts", systemImage: "heart") }
                        Button("Codes Match · Allow " + app.name + " Once") {
                            panel.selection = quick
                            panel.approve()
                        }.buttonStyle(.borderedProminent).disabled(panel.submitted)
                        Button("Choose permissions instead") { customize = true }.disabled(panel.submitted)
                    } else {
                        Picker("New chat saved on this Mac", selection: $panel.selection.model) {
                            Text("Off").tag("")
                            ForEach(status.models ?? []) { item in Text(item.name).tag(item.id) }
                        }
                        .disabled(panel.submitted || status.models?.isEmpty != false)
                        appPermissions.disabled(panel.submitted)
                        Button("Allow Once") { panel.approve() }
                            .buttonStyle(.borderedProminent)
                            .disabled(panel.submitted || panel.selection.approval(for: status) == nil)
                    }
                case "connected":
                    Image(systemName: "iphone.radiowaves.left.and.right").font(.largeTitle)
                    Text("Phone connected").font(.title)
                    let model = status.models?.first(where: { $0.id == panel.selection.model })
                    Text("New chat · " + (model?.name ?? "Off"))
                    let granted = panel.selection.apps.filter(\.selected)
                    if granted.isEmpty {
                        Text("Mini Apps · Off")
                    } else {
                        GroupBox("Mini App permissions") {
                            ScrollView {
                                VStack(alignment: .leading, spacing: 8) {
                                    ForEach(granted) { app in
                                        VStack(alignment: .leading, spacing: 4) {
                                            Text(app.name).fontWeight(.medium)
                                            Text(app.allowDelete ? "Read, edit and delete" : app.allowEdit ? "Read and edit" : "Read only")
                                            if app.allowGeneration, let model = app.generationModel {
                                                Text("Text generation on this Mac · " + model)
                                            }
                                            if app.allowHealth { Text("Receive Wi-Fi transfers from Shortcuts") }
                                            if app.allowCamera { Text("Phone camera · Review each photo on your phone") }
                                            if app.allowVision { Text("Recognize photos on this Mac") }
                                            if app.allowOCR { Text("Read image text on this Mac") }
                                            if app.allowTranscription { Text("Transcribe audio on this Mac") }
                                            if app.allowSpeech {
                                                Text("Speech from this Mac · Plays on your phone")
                                            }
                                        }
                                    }
                                }.frame(maxWidth: .infinity, alignment: .leading)
                            }
                        }.multilineTextAlignment(.leading)
                    }
                    shortcuts
                    Text("Closing this window, locking your Mac or changing networks ends access. You can minimize this window.")
                    if !status.conversation.isEmpty {
                        Button("Stop and Continue on Mac") { panel.stop(takeOver: true) }
                    }
                default: ProgressView()
                }
                Button(panel.connected ? "Disconnect" : "Cancel pairing") { panel.stop() }
            } else if panel.stopping {
                ProgressView("Disconnecting…")
            } else if panel.starting {
                ProgressView("Starting pairing…")
                Button("Cancel pairing") { panel.stop() }
            } else {
                pairingSetup
            }
        }.padding(24).multilineTextAlignment(.center).frame(width: Self.size.width, height: Self.size.height)
    }

    @ViewBuilder private var pairingSetup: some View {
        Text("Pair a phone").font(.title)
        if panel.localOnly {
            Label("Local HTTPS · Same Wi-Fi only", systemImage: "lock.shield")
        } else {
            Picker("Pairing mode", selection: Binding(get: { panel.setup.mode }, set: panel.choose)) {
                Text("Standard").tag(PhonePairingMode.standard)
                Text("Local HTTPS").tag(PhonePairingMode.local)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
        }
        if panel.setup.mode == .standard {
            Spacer(minLength: 8)
            Image(systemName: "iphone.radiowaves.left.and.right")
                .font(.system(size: 52, weight: .light))
                .foregroundStyle(Color.accentColor)
                .accessibilityHidden(true)
            Text("Join the same Wi-Fi on both devices").font(.headline)
            Text("Pairing uses a hosted page on hicove.io by default. Chat and Mini Apps connect directly to this Mac.")
            Spacer(minLength: 8)
        } else {
            Text("This Mac hosts the pairing page on Wi-Fi. Your phone must trust its local root certificate.")
            if panel.preparing {
                ProgressView("Preparing the certificate… Allow Keychain access if prompted.")
            } else if let certificate = panel.setup.certificate {
                ScrollView { certificateInstructions(certificate) }
            } else {
                if panel.localOnly {
                    Button("First time · Set Up iPhone") { panel.choose(.local) }
                    Button("Already trusted · Show QR Code") { panel.prepareLocal(showCode: true) }
                        .buttonStyle(.borderedProminent)
                    shortcuts
                } else {
                    Button("Prepare Certificate") { panel.choose(.local) }
                }
            }
        }
        if !panel.message.isEmpty {
            Text(panel.message).fontWeight(.medium).fixedSize(horizontal: false, vertical: true)
        }
        Text("If an older Mini App asks for setup, open it once on this Mac.")
            .foregroundStyle(.secondary)
        if !panel.localOnly || panel.setup.ready {
            Button("Show QR Code") { panel.begin() }
                .buttonStyle(.borderedProminent)
                .disabled(!panel.setup.ready || panel.preparing)
        }
    }

    private func certificateInstructions(_ certificate: PhoneCertificate) -> some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 8) {
                Text("Wi-Fi address · " + certificate.address).font(.headline)
                Text("Only install this certificate if you trust this Mac and can verify its SHA-256 fingerprint.")
                Text(certificate.fingerprint)
                    .font(.system(.caption, design: .monospaced))
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
                HStack {
                    Button("Save Certificate…") { panel.saveCertificate() }
                    ShareLink(item: PhoneCertificateFile(data: certificate.der),
                              preview: SharePreview(PhoneCertificateFile.name)) {
                        Label("Share…", systemImage: "square.and.arrow.up")
                    }
                    .accessibilityLabel("Share public certificate")
                }
                Divider()
                Text("iPhone · Open the file and install the profile in Settings. Enable full trust under General → About → Certificate Trust Settings.")
                Text("Android · In Settings, search for Install a certificate and choose CA certificate.")
                Text("If the IP address changes, remove the old certificate from your phone and prepare a new one.")
                Button("Prepare Again") { panel.choose(.local) }
            }
            .font(.callout)
            .padding(5)
            .multilineTextAlignment(.leading)
        }
    }

    private var appPermissionBindings: [Binding<Bool>] {
        $panel.selection.apps.flatMap { app in
            app.wrappedValue.permissionKeyPaths.map { app[dynamicMember: $0] }
        }
    }

    private var appPermissions: some View {
        GroupBox {
            if panel.selection.apps.isEmpty {
                Text("No eligible Mini Apps. Enable a copy and finish any pending update, then pair again.")
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Selected apps can read their saved records and photos. Allow All also enables editing, record deletion and every available tool. Disconnect to revoke access.")
                        .fixedSize(horizontal: false, vertical: true)
                    ScrollView {
                        VStack(alignment: .leading, spacing: 8) {
                            ForEach($panel.selection.apps) { $app in
                                Toggle(isOn: $app.selected) { Text(app.name) }
                                if app.selected {
                                    Toggle("Add photos and edit records", isOn: $app.allowEdit).padding(.leading, 20)
                                    if app.allowEdit {
                                        Toggle("Delete records", isOn: $app.allowDelete).padding(.leading, 40)
                                    }
                                }
                                if app.selected && app.canReceive {
                                    Toggle("Allow five-minute Wi-Fi transfers from Shortcuts", isOn: $app.allowHealth)
                                        .padding(.leading, 20)
                                }
                                if app.selected && app.canCapture {
                                    Toggle("Phone camera · Review each photo on your phone", isOn: $app.allowCamera)
                                        .accessibilityLabel(Text(app.name + " · Phone camera · Review each photo on your phone"))
                                        .padding(.leading, 20)
                                }
                                if app.selected, let model = app.generationModel {
                                    Toggle(isOn: $app.allowGeneration) {
                                        Text("Generate text on this Mac with " + model)
                                    }
                                    .accessibilityLabel(Text(app.name + " · Generate text on this Mac with " + model))
                                    .padding(.leading, 20)
                                }
                                if app.selected, let model = app.vision {
                                    Toggle("Recognize photos · " + model, isOn: $app.allowVision)
                                        .accessibilityLabel(Text(app.name + " · Recognize photos · " + model))
                                        .padding(.leading, 20)
                                }
                                if app.selected, let model = app.ocr {
                                    Toggle("Read image text · " + model, isOn: $app.allowOCR)
                                        .accessibilityLabel(Text(app.name + " · Read image text · " + model))
                                        .padding(.leading, 20)
                                }
                                if app.selected, let model = app.transcription {
                                    Toggle("Transcribe audio · " + model, isOn: $app.allowTranscription)
                                        .accessibilityLabel(Text(app.name + " · Transcribe audio · " + model))
                                        .padding(.leading, 20)
                                }
                                if app.selected && app.canSpeak {
                                    Toggle("Use this Mac’s voice to read aloud on your phone", isOn: $app.allowSpeech)
                                        .accessibilityLabel(Text(app.name + " · Use this Mac’s voice to read aloud on your phone"))
                                        .padding(.leading, 20)
                                }
                            }
                        }.frame(maxWidth: .infinity, alignment: .leading)
                    }
                }.padding(4)
            }
        } label: {
            HStack {
                Text("Mini Apps").font(.headline)
                Spacer()
                if !panel.selection.apps.isEmpty {
                    Toggle("Allow All", sources: appPermissionBindings, isOn: \.self)
                        .accessibilityHint("Select or clear every listed app and permission, including record deletion.")
                }
            }
        }
        .toggleStyle(.checkbox)
        .multilineTextAlignment(.leading)
    }

    private func qr(_ value: String) -> NSImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(value.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        let scaled = output.transformed(by: CGAffineTransform(scaleX: 5, y: 5))
        guard let cg = CIContext().createCGImage(scaled, from: scaled.extent) else { return nil }
        return NSImage(cgImage: cg, size: .zero)
    }
}
