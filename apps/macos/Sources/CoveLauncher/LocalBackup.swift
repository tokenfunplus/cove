import Foundation

public struct LocalBackup: Decodable, Sendable {
    public enum Reason: String, Decodable, Sendable {
        case manual, upgrade, restore
    }

    public let id: UUID
    public let created: Date
    public let reason: Reason
    public let bytes: Int64
}

public enum BackupCommand: Sendable {
    case list, create, restore(UUID)

    var arguments: [String] {
        switch self {
        case .list: return ["--list-backups"]
        case .create: return ["--backup"]
        case let .restore(id): return ["--restore-backup", id.uuidString.lowercased()]
        }
    }

    // The separate process holds the same data lock as normal service startup.
    // No control token, SQLite bytes or file paths cross this interface.
    func run(executable: URL) throws -> [LocalBackup] {
        let process = Process()
        process.executableURL = executable
        process.arguments = arguments
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = FileHandle.nullDevice
        try process.run()
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { throw BackupError.unavailable }
        return try decode(data)
    }

    func decode(_ data: Data) throws -> [LocalBackup] {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let timestamp = try decoder.singleValueContainer().decode(String.self)
            if let date = try? Date(timestamp, strategy: .iso8601) { return date }
            return try Date(timestamp, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true))
        }
        let items = try decoder.decode([LocalBackup].self, from: data)
        guard items.allSatisfy({ $0.bytes >= 0 }) else { throw BackupError.unavailable }
        switch self {
        case .list: break
        case .create: guard items.count == 1, items[0].reason == .manual else { throw BackupError.unavailable }
        case .restore: guard items.count == 1, items[0].reason == .restore else { throw BackupError.unavailable }
        }
        return items
    }

    private enum BackupError: Error { case unavailable }
}
