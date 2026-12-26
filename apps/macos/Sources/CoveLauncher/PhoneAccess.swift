import CryptoKit
import Foundation
import Network
import Security

public enum PhonePairingMode: String, Codable {
    case standard, local

    public var title: String { self == .standard ? "Standard" : "Local HTTPS" }
}

public struct PhoneStatus: Decodable {
    public struct Choice: Decodable, Identifiable {
        public let id, name: String
        public private(set) var generation: String?
        public private(set) var speech: Bool?
        public private(set) var health, camera: Bool?
        public private(set) var vision, ocr, transcription: String?
    }

    public let attempt, state, url, code, conversation: String
    public let models, apps: [Choice]?
    public let expires: Int64
    public private(set) var reason: String?
    public private(set) var mode: PhonePairingMode?
    public private(set) var address, certificate, fingerprint: String?
}

public struct PhoneCertificate: Equatable {
    public let address, fingerprint: String
    public let der: Data
    private let interface: String

    public init?(prepared: PhoneStatus, interface: String) {
        guard prepared.state == "ready", prepared.attempt.isEmpty, prepared.mode != .standard,
              let address = prepared.address, let ip = IPv4Address(address),
              ip.rawValue.map({ String($0) }).joined(separator: ".") == address,
              ip.rawValue[0] == 10 || (ip.rawValue[0] == 172 && (16...31).contains(ip.rawValue[1])) ||
                  ip.rawValue.starts(with: [192, 168]),
              let encoded = prepared.certificate, encoded.utf8.count <= 64 * 1024,
              let data = Data(base64Encoded: encoded),
              let certificate = SecCertificateCreateWithData(nil, data as CFData),
              SecCertificateCopyData(certificate) as Data == data else { return nil }
        let digest = SHA256.hash(data: data).map { String(format: "%02X", $0) }.joined(separator: ":")
        guard digest == prepared.fingerprint else { return nil }
        self.interface = interface
        self.address = address
        fingerprint = digest
        der = data
    }

    fileprivate func matches(interface: String) -> Bool { self.interface == interface }
}

public struct PhonePairingSetup {
    public let mode: PhonePairingMode
    public let certificate: PhoneCertificate?

    public init(mode: PhonePairingMode = .standard, certificate: PhoneCertificate? = nil) {
        self.mode = mode
        self.certificate = mode == .local ? certificate : nil
    }

    public var ready: Bool { mode == .standard || certificate != nil }

    public func start(interface: String) -> PhoneControl? {
        guard !interface.isEmpty, mode == .standard || certificate?.matches(interface: interface) == true else { return nil }
        return PhoneControl(action: "start", interface: interface, mode: mode, fingerprint: certificate?.fingerprint)
    }

    public func acceptsInvitation(_ status: PhoneStatus) -> Bool {
        guard status.mode == nil || status.mode == mode,
              let url = URLComponents(string: status.url), url.scheme == "https", url.host != nil,
              url.user == nil, url.password == nil, url.query == nil,
              url.path == "/phone/index.html", url.fragment?.hasPrefix("1.") == true else { return false }
        if mode == .standard { return true }
        guard let certificate, let port = url.port, (1...65535).contains(port) else { return false }
        return url.host == certificate.address
    }
}

public struct PhoneControl: Encodable {
    fileprivate let action: String
    fileprivate var attempt, interface, code, model: String?
    fileprivate var apps: [String]?
    fileprivate var healthApps, cameraApps: [String]?
    fileprivate var visionApps, ocrApps, transcriptionApps: [String]?
    fileprivate var editApps, deleteApps: [String]?
    fileprivate var generationApps, speechApps: [String]?
    fileprivate var mode: PhonePairingMode?
    fileprivate var fingerprint, reason: String?

    var timeout: TimeInterval { action == "prepare" ? 60 : 8 }

    public static func prepare(interface: String) -> Self { Self(action: "prepare", interface: interface, mode: .local) }
    public static func status(attempt: String) -> Self { Self(action: "status", attempt: attempt) }
    public static func stop(attempt: String, reason: String? = nil) -> Self { Self(action: "stop", attempt: attempt, reason: reason) }
}

public struct PhoneAccessSelection {
    public struct App: Identifiable {
        public let id, name: String
        public let generationModel: String?
        public let canSpeak, canReceive, canCapture: Bool
        public var allowEdit = false { didSet { if !allowEdit { allowDelete = false } } }
        public var allowDelete = false
        public var allowHealth = false
        public var allowCamera = false
        public var vision, ocr, transcription: String?
        public var allowVision = false, allowOCR = false, allowTranscription = false
        public var allowGeneration = false
        public var allowSpeech = false

        // Include collapsed children so Allow All works before any copy is selected.
        package var permissionKeyPaths: [WritableKeyPath<Self, Bool>] {
            var paths: [WritableKeyPath<Self, Bool>] = [\.selected, \.allowEdit, \.allowDelete]
            if canReceive { paths.append(\.allowHealth) }
            if canCapture { paths.append(\.allowCamera) }
            if generationModel != nil { paths.append(\.allowGeneration) }
            if vision != nil { paths.append(\.allowVision) }
            if ocr != nil { paths.append(\.allowOCR) }
            if transcription != nil { paths.append(\.allowTranscription) }
            if canSpeak { paths.append(\.allowSpeech) }
            return paths
        }

        public var selected = false {
            didSet {
                if !selected {
                    allowEdit = false
                    allowGeneration = false
                    allowSpeech = false
                    allowHealth = false
                    allowCamera = false
                    allowVision = false
                    allowOCR = false
                    allowTranscription = false
                }
            }
        }
    }

    private let attempt, code: String
    public var model: String
    public var apps: [App]

    // Freeze the list shown with this code. Allow All changes only these checkboxes.
    public init(comparison: PhoneStatus? = nil) {
        func availableModel(_ name: String?) -> String? {
            name?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false ? name : nil
        }
        attempt = comparison?.attempt ?? ""
        code = comparison?.code ?? ""
        model = comparison?.models?.first?.id ?? ""
        apps = (comparison?.apps ?? []).map { choice in
            let model = choice.generation?.trimmingCharacters(in: .whitespacesAndNewlines)
            return App(id: choice.id, name: choice.name, generationModel: model?.isEmpty == false ? model : nil,
                       canSpeak: choice.speech == true, canReceive: comparison?.mode == .local && choice.health == true,
                       canCapture: choice.camera == true, vision: availableModel(choice.vision),
                       ocr: availableModel(choice.ocr), transcription: availableModel(choice.transcription))
        }
    }

    // Explicit single-copy action. Do not carry over any custom grants.
    public func quickSelection(for status: PhoneStatus, allowGeneration: Bool = false) -> Self? {
        // Show the separate phone camera and record editing choices for camera Apps.
        guard apps.count == 1, !apps[0].canCapture, status.apps?.count == 1,
              status.apps?.first?.camera != true, status.mode == .local else { return nil }
        var choice = Self(comparison: status)
        guard choice.apps[0].id == apps[0].id, choice.apps[0].name == apps[0].name,
              choice.apps[0].generationModel == apps[0].generationModel,
              choice.apps[0].vision == apps[0].vision, choice.apps[0].canReceive == apps[0].canReceive,
              attempt == status.attempt, code == status.code else { return nil }
        choice.model = ""
        choice.apps[0].selected = true
        choice.apps[0].allowGeneration = allowGeneration && apps[0].generationModel != nil
        choice.apps[0].allowVision = apps[0].vision != nil
        choice.apps[0].allowHealth = apps[0].canReceive
        return choice.approval(for: status) == nil ? nil : choice
    }

    public func approval(for status: PhoneStatus) -> PhoneControl? {
        guard status.state == "compare", !attempt.isEmpty, attempt == status.attempt,
              code == status.code, code.utf8.count == 6, code.utf8.allSatisfy({ (48...57).contains($0) }),
              model.isEmpty || status.models?.contains(where: { $0.id == model }) == true else { return nil }
        var available: [String: PhoneStatus.Choice] = [:]
        for choice in status.apps ?? [] {
            guard available[choice.id] == nil else { return nil }
            available[choice.id] = choice
        }
        var selected: [String] = [], generation: [String] = [], speech: [String] = []
        var edits: [String] = [], deletions: [String] = []
        var health: [String] = [], camera: [String] = []
        var vision: [String] = [], ocr: [String] = [], transcription: [String] = []
        for app in apps where app.selected || app.allowGeneration || app.allowSpeech ||
            app.allowHealth || app.allowCamera || app.allowVision || app.allowOCR || app.allowTranscription {
            guard app.selected, !app.id.isEmpty, let current = available.removeValue(forKey: app.id),
                  current.name == app.name else { return nil }
            guard !app.allowDelete || app.allowEdit else { return nil }
            if app.allowEdit { edits.append(app.id) }
            if app.allowDelete { deletions.append(app.id) }
            selected.append(app.id)
            if app.allowHealth {
                guard app.canReceive, current.health == true, status.mode == .local else { return nil }
                health.append(app.id)
            }
            if app.allowCamera {
                guard app.canCapture, current.camera == true else { return nil }
                camera.append(app.id)
            }
            if app.allowVision {
                guard let name = app.vision, !name.isEmpty, name == current.vision else { return nil }
                vision.append(app.id)
            }
            if app.allowOCR {
                guard let name = app.ocr, !name.isEmpty, name == current.ocr else { return nil }
                ocr.append(app.id)
            }
            if app.allowTranscription {
                guard let name = app.transcription, !name.isEmpty, name == current.transcription else { return nil }
                transcription.append(app.id)
            }

            if app.allowGeneration {
                guard let displayed = app.generationModel,
                      displayed == current.generation?.trimmingCharacters(in: .whitespacesAndNewlines) else { return nil }
                generation.append(app.id)
            }
            if app.allowSpeech {
                guard app.canSpeak, current.speech == true else { return nil }
                speech.append(app.id)
            }
        }
        guard !model.isEmpty || !selected.isEmpty else { return nil }
        return PhoneControl(action: "approve", attempt: attempt, code: code, model: model, apps: selected,
                            healthApps: health.isEmpty ? nil : health,
                            cameraApps: camera.isEmpty ? nil : camera,
                            visionApps: vision.isEmpty ? nil : vision,
                            ocrApps: ocr.isEmpty ? nil : ocr,
                            transcriptionApps: transcription.isEmpty ? nil : transcription,
                            editApps: edits.isEmpty ? nil : edits,
                            deleteApps: deletions.isEmpty ? nil : deletions,
                            generationApps: generation.isEmpty ? nil : generation,
                            speechApps: speech.isEmpty ? nil : speech)
    }
}
