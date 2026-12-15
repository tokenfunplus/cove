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
    }

    public let attempt, state, url, code, conversation: String
    public let models, apps: [Choice]?
    public let expires: Int64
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
    fileprivate var generationApps, speechApps: [String]?
    fileprivate var mode: PhonePairingMode?
    fileprivate var fingerprint: String?

    var timeout: TimeInterval { action == "prepare" ? 60 : 8 }

    public static func prepare(interface: String) -> Self { Self(action: "prepare", interface: interface, mode: .local) }
    public static func status(attempt: String) -> Self { Self(action: "status", attempt: attempt) }
    public static func stop(attempt: String) -> Self { Self(action: "stop", attempt: attempt) }
}

public struct PhoneAccessSelection {
    public struct App: Identifiable {
        public let id, name: String
        public let generationModel: String?
        public let canSpeak: Bool
        public var allowGeneration = false
        public var allowSpeech = false
        public var selected = false {
            didSet {
                if !selected {
                    allowGeneration = false
                    allowSpeech = false
                }
            }
        }
    }

    private let attempt, code: String
    public var model: String
    public var apps: [App]

    // Freeze the list shown with this code. Allow All changes only these checkboxes.
    public init(comparison: PhoneStatus? = nil) {
        attempt = comparison?.attempt ?? ""
        code = comparison?.code ?? ""
        model = comparison?.models?.first?.id ?? ""
        apps = (comparison?.apps ?? []).map { choice in
            let model = choice.generation?.trimmingCharacters(in: .whitespacesAndNewlines)
            return App(id: choice.id, name: choice.name, generationModel: model?.isEmpty == false ? model : nil,
                       canSpeak: choice.speech == true)
        }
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
        for app in apps where app.selected || app.allowGeneration || app.allowSpeech {
            guard app.selected, !app.id.isEmpty, let current = available.removeValue(forKey: app.id),
                  current.name == app.name else { return nil }
            selected.append(app.id)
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
                            generationApps: generation.isEmpty ? nil : generation,
                            speechApps: speech.isEmpty ? nil : speech)
    }
}
